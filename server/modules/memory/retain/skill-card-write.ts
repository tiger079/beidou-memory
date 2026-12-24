import {
  BadRequestException,
  NotFoundException,
  type Logger,
} from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { RetainResult, SkillVerificationItem } from '@shared/api.interface';
import { clamp01 } from '../memory-primitives';
import { isPgUniqueViolation } from '@server/common/utils/pg-errors';
import {
  retainAudit,
  skillCards,
  skillEvents,
  worldFacts,
} from '@server/database/schema';
import { coerceStringArray, type AiService } from '../ai.service';
import { bm25TermsOf } from '../bm25-tokenize';
import type { NewMemoryRef } from '../link-edges.shared';
import {
  normalizeDecisionGuidance,
  normalizeExamples,
  normalizeParameters,
  normalizeProcedure,
} from '../skill-card.util';
import {
  appendSkillCardHistory,
  captureSkillCardSnapshot,
  type SkillCardContentRow,
} from '../skill-card-history';
import {
  buildSkillMergeInput,
  parseMergedSkillCard,
  rowToMergeContent,
  type SkillCardMergedContent,
} from '../skill-card-merge';
import { tagSkillCardNetwork } from '../skill-network';
import { sanitizeUtf8 } from '../text-sanitize';
import type { UsageMetricsService } from '../usage-metrics.service';
import {
  INFLIGHT_STATUSES,
  toOccurredAt,
  type RetainExecuteParams,
  type SkillAutoMeta,
} from './acceptance';

export interface SkillCardWriteDeps {
  db: PostgresJsDatabase;
  logger: Logger;
  metricsService: UsageMetricsService;
  /** v1.48.0 同名归并 LLM 融合（失败/超时降级整体覆盖，不阻断写入） */
  aiService: AiService;
  /** 增量建边钩子：内部已吞掉失败，不影响写入结果 */
  buildLinks: (bankId: string, refs: NewMemoryRef[]) => Promise<void>;
}

/** 归并预读投影：内容字段 + 历史 + 版本 + 来源 + 自动卡新列（乐观锁与前像采集共用） */
type MergeCandidateRow = SkillCardContentRow & {
  id: string;
  sourceMemoryIds: unknown;
  contentHistory: unknown;
  origin: string;
  provenanceJson: unknown;
  evidenceJson: unknown;
};

const mergeCandidateColumns = {
  id: skillCards.id,
  version: skillCards.version,
  sourceMemoryIds: skillCards.sourceMemoryIds,
  contentHistory: skillCards.contentHistory,
  origin: skillCards.origin,
  provenanceJson: skillCards.provenanceJson,
  evidenceJson: skillCards.evidenceJson,
  invocationGuide: skillCards.invocationGuide,
  procedureJson: skillCards.procedureJson,
  parametersJson: skillCards.parametersJson,
  examplesJson: skillCards.examplesJson,
  decisionGuidanceJson: skillCards.decisionGuidanceJson,
};

/** 自动卡新列（v1.49.0）：无 autoMeta 时整块不出现，既有调用零变化 */
interface AutoColumns {
  triggerJson: string[];
  preconditionsJson: string[];
  verificationJson: SkillVerificationItem[];
  invalidatorsJson: string[];
  evidenceJson: Record<string, unknown> | null;
  origin: string;
  provenanceJson: Record<string, unknown>;
}

/** 归并时自动卡列的更新补丁：只追加 origin/provenance（+ evidence 并集），不碰内容新列 */
interface AutoMergePatch {
  origin: string;
  provenanceJson: Record<string, unknown>;
  evidenceJson?: Record<string, unknown>;
}

function autoColumnsOf(autoMeta: SkillAutoMeta): AutoColumns {
  const draft = autoMeta.draft;
  return {
    triggerJson: draft?.trigger ?? [],
    preconditionsJson: draft?.preconditions ?? [],
    verificationJson: draft?.verification ?? [],
    invalidatorsJson: draft?.invalidators ?? [],
    evidenceJson: draft?.evidence ?? null,
    origin: autoMeta.origin,
    provenanceJson: autoMeta.provenance,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function stringArrayOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v: unknown): v is string => typeof v === 'string')
    : [];
}

/**
 * 归并时新列的保守策略（融合链路不认识新列）：
 * evidence 只把 episodeIds / memoryIds 做并集追加，其余字段沿用旧值。
 */
function mergeAutoEvidence(
  current: unknown,
  incoming: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (incoming === undefined) return null;
  const base = asRecord(current) ?? {};
  const episodeIds = [
    ...new Set([
      ...stringArrayOf(base.episodeIds),
      ...stringArrayOf(incoming.episodeIds),
    ]),
  ];
  const memoryIds = [
    ...new Set([
      ...stringArrayOf(base.memoryIds),
      ...stringArrayOf(incoming.memoryIds),
    ]),
  ];
  return { ...base, ...incoming, episodeIds, memoryIds };
}

/**
 * L1 技能卡写入路径：跳过通用文本抽取与观察整合，
 * content 照常写 world_facts（保检索），技能卡与事件同事务落库。
 * 同名归并（含 23505 竞态转归并）共用同一 mergeIntoCard 更新原语。
 */
export async function writeSkillCard(
  deps: SkillCardWriteDeps,
  req: RetainExecuteParams,
  auditId: string,
): Promise<RetainResult> {
  const { db, logger } = deps;
  const card = req.skillCard;
  if (card === undefined) {
    throw new BadRequestException('技能卡载荷缺失');
  }
  const startedAt = Date.now();
  const name = sanitizeUtf8(card.name).trim();
  if (name.length === 0) {
    throw new BadRequestException('技能卡名称不能为空');
  }
  const occurredAt = toOccurredAt(req.occurredAt);
  const invocationGuide =
    card.invocationGuide !== undefined
      ? sanitizeUtf8(card.invocationGuide)
      : null;
  const procedure = normalizeProcedure(card.procedure);
  const parameters = normalizeParameters(card.parameters);
  const examples = normalizeExamples(card.examples);
  const decisionGuidance = normalizeDecisionGuidance(card.decisionGuidance);

  /**
   * 第一段（事务外，无行锁）：预读同名旧卡 → LLM 总结融合。
   * 禁止在 FOR UPDATE 事务内等 LLM（最长 120s 持锁）；
   * 融合失败/超时/守卫不过一律降级整体覆盖（旧行为），前像照存。
   */
  const incoming: SkillCardMergedContent = {
    invocationGuide,
    procedure,
    parameters,
    examples,
    decisionGuidance,
  };
  let plannedMerge: {
    baseVersion: number;
    content: SkillCardMergedContent;
  } | null = null;
  const priorRows: MergeCandidateRow[] = await db
    .select(mergeCandidateColumns)
    .from(skillCards)
    .where(
      and(
        eq(skillCards.bankId, req.bankId),
        sql`lower(${skillCards.name}) = lower(${name})`,
      ),
    )
    .limit(1);
  const priorRow = priorRows[0];
  if (priorRow !== undefined) {
    const oldContent = rowToMergeContent(priorRow);
    try {
      const raw: unknown = await deps.aiService.skillMerge(
        buildSkillMergeInput(oldContent, incoming),
      );
      const parsed = parseMergedSkillCard(raw, oldContent);
      if (parsed !== null) {
        plannedMerge = { baseVersion: priorRow.version, content: parsed };
      } else {
        logger.warn(
          `技能卡融合输出未过防丢失守卫，降级整体覆盖 name=${name}`,
        );
      }
    } catch (error) {
      logger.warn(
        `技能卡融合调用失败，降级整体覆盖 name=${name}：` +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }

  let skillId = '';
  let factId = '';
  let cardVersion = 1;
  let revised = false;
  let mergeMode: 'llm' | 'overwrite' = 'overwrite';
  await db.transaction(async (tx) => {
    const network = await tagSkillCardNetwork(
      tx,
      req.bankId,
      name,
      req.content,
      occurredAt,
    );
    const factRows = await tx
      .insert(worldFacts)
      .values({
        bankId: req.bankId,
        content: req.content,
        source: req.source,
        occurredAt,
        entities: network.entities,
        entitiesBackfilledAt: new Date(),
        bm25Terms: bm25TermsOf(req.content),
      })
      .returning({ id: worldFacts.id });
    factId = factRows[0].id;

    /**
     * 归并更新原语：FOR UPDATE 行锁由调用方先取、
     * η / 试验计数 / 状态保留不重置，来源追加、version+1、刷 lastUsedAt、写 revised 事件。
     * v1.48.0：融合结果仅在乐观版本校验通过时采用（LLM 窗口内卡被并发修改即回退覆盖）；
     * 覆盖前把当前内容存前像入 content_history（限长 20），事件与审计留痕 mergeMode。
     */
    const mergeIntoCard = async (
      current: MergeCandidateRow,
    ): Promise<{ id: string; version: number }> => {
      const mergedSources: string[] = coerceStringArray(current.sourceMemoryIds);
      if (!mergedSources.includes(factId)) mergedSources.push(factId);
      const useLlm =
        plannedMerge !== null && plannedMerge.baseVersion === current.version;
      if (plannedMerge !== null && !useLlm) {
        logger.warn(
          `技能卡融合结果已过期（版本冲突），降级整体覆盖 name=${name}`,
        );
      }
      const content: SkillCardMergedContent = useLlm
        ? plannedMerge.content
        : incoming;
      mergeMode = useLlm ? 'llm' : 'overwrite';
      const autoMeta = req.autoMeta;
      const autoEvidence =
        autoMeta === undefined
          ? null
          : mergeAutoEvidence(current.evidenceJson, autoMeta.draft?.evidence);
      const autoPatch: AutoMergePatch | null =
        autoMeta === undefined
          ? null
          : {
              origin: autoMeta.origin,
              provenanceJson: {
                ...(asRecord(current.provenanceJson) ?? {}),
                ...autoMeta.provenance,
              },
              ...(autoEvidence !== null ? { evidenceJson: autoEvidence } : {}),
            };
      const nextHistory = appendSkillCardHistory(
        current.contentHistory,
        captureSkillCardSnapshot(current, 'merge'),
      );
      const updatedRows = await tx
        .update(skillCards)
        .set({
          invocationGuide: content.invocationGuide,
          procedureJson: content.procedure,
          parametersJson: content.parameters,
          examplesJson: content.examples,
          decisionGuidanceJson: content.decisionGuidance,
          contentHistory: nextHistory,
          sourceMemoryIds: mergedSources,
          version: sql`${skillCards.version} + 1`,
          lastUsedAt: new Date(),
          updatedAt: new Date(),
          // v1.49.0：自动卡归并只追加 origin/provenance（内容新列保留旧值）
          ...(autoPatch !== null ? autoPatch : {}),
        })
        .where(eq(skillCards.id, current.id))
        .returning({ id: skillCards.id, version: skillCards.version });
      if (updatedRows.length === 0) {
        throw new NotFoundException(`技能卡更新未生效: ${current.id}`);
      }
      const merged = updatedRows[0];
      await tx.insert(skillEvents).values({
        bankId: req.bankId,
        skillId: merged.id,
        eventType: 'revised',
        payloadJson: {
          auditId,
          sourceMemoryId: factId,
          version: merged.version,
          name,
          mergeMode,
          ...(autoMeta !== undefined
            ? {
                origin: autoMeta.origin,
                candidateId: autoMeta.provenance.candidateId,
              }
            : {}),
        } as Record<string, unknown>,
      });
      return merged;
    };

    // 同名归并：卡片名大小写不敏感查重，命中则更新定型内容（η 与试验计数保留）
    const existingCards: MergeCandidateRow[] = await tx
      .select(mergeCandidateColumns)
      .from(skillCards)
      .where(
        and(
          eq(skillCards.bankId, req.bankId),
          sql`lower(${skillCards.name}) = lower(${name})`,
        ),
      )
      .limit(1)
      .for('update');
    const existingCard = existingCards[0];
    if (existingCard !== undefined) {
      const merged = await mergeIntoCard(existingCard);
      skillId = merged.id;
      cardVersion = merged.version;
      revised = true;
    } else {
      try {
        await tx.execute(sql`SAVEPOINT skill_card_insert`);
        const cardRows = await tx
          .insert(skillCards)
          .values({
            bankId: req.bankId,
            name,
            invocationGuide,
            procedureJson: procedure,
            parametersJson: parameters,
            examplesJson: examples,
            decisionGuidanceJson: decisionGuidance,
            status: 'candidate',
            sourceMemoryIds: [factId] as string[],
            version: 1,
            lastUsedAt: new Date(),
            // v1.50.0：调用方可声明新卡初始 η（缺省走列默认 0.5）；归并分支保留旧 η
            ...(card.eta !== undefined ? { eta: clamp01(card.eta) } : {}),
            ...(req.autoMeta !== undefined
              ? autoColumnsOf(req.autoMeta)
              : {}),
          })
          .returning({ id: skillCards.id });
        skillId = cardRows[0].id;
        await tx.insert(skillEvents).values({
          bankId: req.bankId,
          skillId,
          eventType: 'created',
          payloadJson: {
            auditId,
            sourceMemoryId: factId,
            name,
            ...(req.autoMeta !== undefined
              ? {
                  origin: req.autoMeta.origin,
                  candidateId: req.autoMeta.provenance.candidateId,
                }
              : {}),
          } as Record<string, unknown>,
        });
      } catch (error) {
        if (!isPgUniqueViolation(error)) throw error;
        await tx.execute(sql`ROLLBACK TO SAVEPOINT skill_card_insert`);
        const raced: MergeCandidateRow[] = await tx
          .select(mergeCandidateColumns)
          .from(skillCards)
          .where(
            and(
              eq(skillCards.bankId, req.bankId),
              sql`lower(${skillCards.name}) = lower(${name})`,
            ),
          )
          .limit(1)
          .for('update');
        if (raced.length === 0) throw error;
        const merged = await mergeIntoCard(raced[0]);
        skillId = merged.id;
        cardVersion = merged.version;
        revised = true;
      }
    }
  });

  const auditRows = await db
    .update(retainAudit)
    .set({
      status: 'ok',
      detail: `技能卡${revised ? `同名归并(${mergeMode})` : '写入'}：${name}（skillId=${skillId}，v${cardVersion}，来源记忆=${factId.slice(0, 8)}）`.slice(
        0,
        500,
      ),
    })
    .where(
      and(
        eq(retainAudit.id, auditId),
        inArray(retainAudit.status, INFLIGHT_STATUSES),
      ),
    )
    .returning({ id: retainAudit.id });
  if (auditRows.length === 0) {
    logger.warn(`技能卡审计 ${auditId} 更新未生效（已被接替或状态已流转）`);
  }
  logger.log(
    `技能卡写入完成 auditId=${auditId} skillId=${skillId} name=${name}`,
  );
  // M4 观测行：技能卡写入收口（旁路，不阻塞返回）
  void deps.metricsService
    .recordObserve('retain_observe', {
      durationMs: Date.now() - startedAt,
      detail: `技能卡写入 facts 1 experiences 0 skillId=${skillId} v${cardVersion}`,
    })
    .catch(() => undefined);
  await deps.buildLinks(req.bankId, [
    {
      id: factId,
      network: 'world_fact',
      occurredAt: occurredAt === null ? null : occurredAt.toISOString(),
    },
  ]);
  return {
    auditId,
    degraded: false,
    chunks: 1,
    extracted: {
      facts: [req.content],
      experiences: [],
      entities: [name],
      relations: [],
    },
  };
}

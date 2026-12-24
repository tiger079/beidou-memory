import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, eq, inArray } from 'drizzle-orm';
import type {
  MemoryItem,
  MemoryNetworkType,
  ReflectCitation,
  ReflectDeltaOp,
  ReflectReq,
  ReflectResult,
} from '@shared/api.interface';
import {
  experiences,
  invalidatedMemoryUnits,
  mentalModels,
  observations,
  worldFacts,
} from '@server/database/schema';
import { AiService, coerceStringArray } from './ai.service';
import {
  BankDispositionService,
  type BankDisposition,
} from './bank-disposition';
import { bm25TermsOf } from './bm25-tokenize';
import { tagEntities } from './entity-tag';
import { appendModelHistory } from './mental-model-history';
import { formatMemoryDateLabel } from './memory-primitives';
import {
  captureAndDeleteLinks,
  capturePreimage,
} from './memory-archive.shared';
import { NotifyService } from './notify.service';
import { RecallService } from './recall.service';
import { loadSkillSourceIds } from './skill-source.shared';

const ANSWER_MAX_LENGTH = 2000;
const EVIDENCE_MAX_LENGTH = 200;
const REFLECT_TOKEN_BUDGET = 3000;
const REVISION_REASON = 'reflect_revision';
/** 召回为空时的固定结论文本（不调用反思插件） */
const EMPTY_RECALL_ANSWER = '无可用的证据支撑，本次反思未形成结论。';

/**
 * 修订 id 归一化：容忍 LLM 带引号/反引号包裹、
 * mem_/memory_/id_ 前缀、去连字符或不完整拼接的 uuid 引用。
 * 无法唯一命中合法 id 集合时返回 null（视为幻觉）。
 */
const normalizeMemoryId = (
  raw: string,
  validIds: Iterable<string>,
): string | null => {
  const valid = new Set(validIds);
  const stripped = raw.trim().replace(/^[\W_]+|[\W_]+$/g, '');
  const unprefixed = stripped.replace(/^(mem_|memory_|id_)/i, '');
  const uuidMatch = raw.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );
  const candidates: string[] = [
    ...new Set([stripped, unprefixed, uuidMatch?.[0] ?? ''].filter(Boolean)),
  ];

  for (const candidate of candidates) {
    if (valid.has(candidate)) return candidate;
  }

  const compactById = new Map<string, string>();
  for (const id of valid) {
    compactById.set(id.replace(/-/g, '').toLowerCase(), id);
  }
  for (const candidate of candidates) {
    const hit = compactById.get(candidate.replace(/-/g, '').toLowerCase());
    if (hit) return hit;
  }
  return null;
};

/** db.transaction 回调的 tx 参数类型 */
type ReflectTx = Parameters<
  Parameters<PostgresJsDatabase['transaction']>[0]
>[0];

/** citations 的单数 network → 表名（mental_model 无对应表，跳过） */
const NETWORK_TABLE_NAMES: Record<MemoryNetworkType, string | null> = {
  world_fact: 'world_facts',
  experience: 'experiences',
  observation: 'observations',
  mental_model: null,
};

@Injectable()
export class ReflectService {
  private readonly logger = new Logger(ReflectService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly recallService: RecallService,
    private readonly aiService: AiService,
    private readonly notifyService: NotifyService,
    private readonly dispositionService: BankDispositionService,
  ) {}

  async reflect(
    req: ReflectReq,
    userId: string,
    notify: boolean,
  ): Promise<ReflectResult> {
    const recallRes = await this.recallService.recall({
      bankId: req.bankId,
      query: req.query,
      tokenBudget: REFLECT_TOKEN_BUDGET,
      rerank: true,
    });
    const candidates: MemoryItem[] = recallRes.items.filter(
      (item: MemoryItem): boolean => item.content.trim().length > 0,
    );
    // 召回为空：插件对 memory_entries 必填校验会拒收空串，直接返回无证据结论
    if (candidates.length === 0) {
      this.logger.log(`反思召回为空，跳过插件调用 bankId=${req.bankId}`);
      return {
        answer: EMPTY_RECALL_ANSWER,
        confidence: 0,
        citations: [],
        writtenObservationId: null,
        deltaOps: [],
        appliedOps: 0,
      };
    }
    const memoryEntries = candidates
      .map((item: MemoryItem) => {
        const occurred = item.occurredAt
          ? item.occurredAt.slice(0, 10)
          : null;
        const stated = item.createdAt ? item.createdAt.slice(0, 10) : null;
        const datePrefix: string = formatMemoryDateLabel(occurred, stated);
        return `[${item.id}] (${item.network}) ${datePrefix}${item.content}`;
      })
      .join('\n');
    const disposition: BankDisposition = await this.dispositionService.resolve(
      req.bankId,
    );
    const reflection = await this.aiService.reflect(
      req.query,
      memoryEntries,
      disposition,
    );

    const itemById = new Map(
      recallRes.items.map((item: MemoryItem) => [item.id, item]),
    );
    const citations: ReflectCitation[] = [];
    for (const rawCitationId of reflection.citations) {
      const citationId = normalizeMemoryId(rawCitationId, itemById.keys());
      const item = citationId ? itemById.get(citationId) : undefined;
      if (item) {
        citations.push({
          id: item.id,
          network: item.network,
          content: item.content,
          refId: item.refId ?? null,
        });
      }
    }

    let writtenObservationId: string | null = null;
    if (req.writeBack === true) {
      const evidence = citations.map(
        (c: ReflectCitation) => c.content.slice(0, EVIDENCE_MAX_LENGTH),
      );
      const statement = reflection.answer.slice(0, ANSWER_MAX_LENGTH);
      const citationIds: string[] = citations.map((c: ReflectCitation) => c.id);
      const [factEntityRows, expEntityRows, obsEntityRows] = await Promise.all([
        citationIds.length > 0
          ? this.db
              .select({ entities: worldFacts.entities })
              .from(worldFacts)
              .where(inArray(worldFacts.id, citationIds))
          : Promise.resolve([] as { entities: unknown }[]),
        citationIds.length > 0
          ? this.db
              .select({ entities: experiences.entities })
              .from(experiences)
              .where(inArray(experiences.id, citationIds))
          : Promise.resolve([] as { entities: unknown }[]),
        citationIds.length > 0
          ? this.db
              .select({ entities: observations.entities })
              .from(observations)
              .where(inArray(observations.id, citationIds))
          : Promise.resolve([] as { entities: unknown }[]),
      ]);
      const candidateEntities: string[] = [
        ...new Set(
          [...factEntityRows, ...expEntityRows, ...obsEntityRows].flatMap(
            (row: { entities: unknown }) => coerceStringArray(row.entities),
          ),
        ),
      ];
      const observationEntities: string[] = await tagEntities(
        this.db,
        req.bankId,
        statement,
        candidateEntities,
      );
      // occurred_at 上卷：观察发生时间取所引用记忆的最大发生时间，无则置空
      const citationTimes = citationIds
        .map((id: string) => itemById.get(id)?.occurredAt)
        .filter(
          (v: string | null | undefined): v is string =>
            typeof v === 'string' && v !== '',
        )
        .map((v: string) => new Date(v).getTime())
        .filter((t: number) => Number.isFinite(t));
      const occurredAt =
        citationTimes.length > 0
          ? new Date(Math.max(...citationTimes))
          : null;
      const inserted = await this.db
        .insert(observations)
        .values({
          bankId: req.bankId,
          statement,
          confidence: reflection.confidence,
          evidence,
          proofCount: 1,
          occurredAt,
          sourceIds: citations.map((c: ReflectCitation) => c.id),
          bm25Terms: bm25TermsOf(statement),
          entities: observationEntities,
          entitiesBackfilledAt: new Date(),
        })
        .returning({ id: observations.id });
      writtenObservationId = inserted[0].id;
    }

    // 修订环节：组装反思内容 → LLM 判定结构化修订操作
    const modelRows = await this.db
      .select({
        id: mentalModels.id,
        question: mentalModels.question,
        answer: mentalModels.answer,
      })
      .from(mentalModels)
      .where(eq(mentalModels.bankId, req.bankId));
    const modelIds = new Set(
      modelRows.map((row: { id: string }) => row.id),
    );

    const citationLines = citations
      .map((c: ReflectCitation) => {
        const tableName = NETWORK_TABLE_NAMES[c.network];
        return tableName ? `[${c.id}] (${tableName}) ${c.content}` : null;
      })
      .filter((line: string | null): line is string => line !== null);
    const modelLines = modelRows.map(
      (m: { id: string; question: string; answer: string }) =>
        `[${m.id}] 问题: ${m.question} 答案: ${m.answer}`,
    );
    const reflectionContent = [
      `反思主题: ${req.query}`,
      `推理回答: ${reflection.answer}`,
      `引用记忆:\n${
        citationLines.length > 0 ? citationLines.join('\n') : '（无）'
      }`,
      `心智模型现状:\n${
        modelLines.length > 0 ? modelLines.join('\n') : '（无）'
      }`,
    ].join('\n');

    let deltaOps: ReflectDeltaOp[] = [];
    if (req.applyRevisions === true) {
      try {
        deltaOps = await this.aiService.reviseOps(reflectionContent);
      } catch (error) {
        this.logger.warn(
          `修订操作判定失败，本次跳过修订环节: ${
            error instanceof Error ? error.stack : String(error)
          }`,
        );
      }
    }

    // 应用操作：仅 applyRevisions=true 时执行，失败单条跳过
    let appliedOps = 0;
    if (req.applyRevisions === true) {
      const citationIds = new Set(
        citations.map((c: ReflectCitation) => c.id),
      );
      const hasInvalidateOp: boolean = deltaOps.some(
        (op: ReflectDeltaOp) => op.op === 'invalidate_memory',
      );
      const skillSourceIds: Set<string> = hasInvalidateOp
        ? await loadSkillSourceIds(this.db, [req.bankId])
        : new Set<string>();
      const normalizedTargetIds = new Map<string, string>();
      for (const op of deltaOps) {
        const normalizedTarget = op.op === 'invalidate_memory'
          ? normalizeMemoryId(op.targetId, citationIds)
          : null;
        const normalizedModel = op.op === 'revise_mental_model'
          ? normalizeMemoryId(op.modelId, modelIds)
          : null;
        if (normalizedTarget) normalizedTargetIds.set(op.targetId, normalizedTarget);
        if (normalizedModel) normalizedTargetIds.set(op.modelId, normalizedModel);
      }
      for (const rawOp of deltaOps) {
        const op: ReflectDeltaOp =
          rawOp.op === 'invalidate_memory' && normalizedTargetIds.has(rawOp.targetId)
            ? { ...rawOp, targetId: normalizedTargetIds.get(rawOp.targetId) as string }
            : rawOp.op === 'revise_mental_model' && normalizedTargetIds.has(rawOp.modelId)
              ? { ...rawOp, modelId: normalizedTargetIds.get(rawOp.modelId) as string }
              : rawOp;
        try {
          const applied =
            op.op === 'invalidate_memory'
              ? await this.applyInvalidateMemory(
                  req.bankId,
                  op,
                  citationIds,
                  skillSourceIds,
                )
              : await this.applyReviseMentalModel(req.bankId, op, modelIds);
          if (applied) appliedOps += 1;
        } catch (error) {
          this.logger.warn(
            `修订操作应用失败已跳过（${op.op}）: ${
              error instanceof Error ? error.stack : String(error)
            }`,
          );
        }
      }
    }

    if (notify) {
      try {
        await this.notifyService.sendSummary(
          [userId],
          'Beidou 反思摘要',
          reflection.answer.slice(0, ANSWER_MAX_LENGTH),
        );
      } catch (error) {
        this.logger.warn(
          `反思摘要通知失败: ${
            error instanceof Error ? error.stack : String(error)
          }`,
        );
      }
    }

    return {
      answer: reflection.answer,
      confidence: reflection.confidence,
      citations,
      writtenObservationId,
      deltaOps,
      appliedOps,
    };
  }

  /** 撤回引用记忆：删原行 + 写 invalidated_memory_units 存档（单事务） */
  private async applyInvalidateMemory(
    bankId: string,
    op: ReflectDeltaOp,
    citationIds: Set<string>,
    skillSourceIds: Set<string>,
  ): Promise<boolean> {
    if (skillSourceIds.has(op.targetId)) {
      this.logger.warn(
        `跳过撤回操作：${op.targetId} 是技能卡来源记忆（已豁免）`,
      );
      return false;
    }
    if (!citationIds.has(op.targetId)) {
      this.logger.warn(
        `跳过撤回操作：targetId ${op.targetId} 不在本次引用记忆集合内（疑似 LLM 幻觉）`,
      );
      return false;
    }
    const invalidated = await this.db.transaction(
      async (tx): Promise<boolean> => {
        const content = await this.readSourceContent(
          tx,
          op.network,
          op.targetId,
          bankId,
        );
        if (content === null) return false;
        const causalLinks = await captureAndDeleteLinks(
          tx,
          bankId,
          op.targetId,
        );
        const preimage = await capturePreimage(tx, op.network, op.targetId);
        const deletedCount = await this.deleteSourceRow(
          tx,
          op.network,
          op.targetId,
          bankId,
        );
        if (deletedCount === 0) return false;
        await tx.insert(invalidatedMemoryUnits).values({
          bankId,
          sourceTable: op.network,
          sourceId: op.targetId,
          content,
          reason: REVISION_REASON,
          detail: op.reason,
          causalLinks,
          preimage,
        });
        return true;
      },
    );
    if (!invalidated) {
      this.logger.warn(
        `跳过撤回操作：源记忆 ${op.targetId}（${op.network}）不存在或删除未生效`,
      );
    }
    return invalidated;
  }

  /** 修订心智模型答案 */
  private async applyReviseMentalModel(
    bankId: string,
    op: ReflectDeltaOp,
    modelIds: Set<string>,
  ): Promise<boolean> {
    if (!modelIds.has(op.modelId)) {
      this.logger.warn(
        `跳过心智模型修订：modelId ${op.modelId} 不属于该记忆库（疑似 LLM 幻觉）`,
      );
      return false;
    }
    if (op.revisedAnswer.length === 0) {
      this.logger.warn(
        `跳过心智模型修订：modelId ${op.modelId} 的 revisedAnswer 为空`,
      );
      return false;
    }
    const modelRows = await this.db
      .select({
        answer: mentalModels.answer,
        refreshedAt: mentalModels.refreshedAt,
        history: mentalModels.history,
      })
      .from(mentalModels)
      .where(and(eq(mentalModels.id, op.modelId), eq(mentalModels.bankId, bankId)));
    if (modelRows.length === 0) return false;
    const prior = modelRows[0];
    const revisedAt = new Date();
    const updated = await this.db
      .update(mentalModels)
      .set({
        answer: op.revisedAnswer,
        refreshedAt: revisedAt,
        updatedAt: revisedAt,
        history: appendModelHistory(prior.history, {
          answer: prior.answer,
          refreshedAt:
            prior.refreshedAt === null
              ? null
              : prior.refreshedAt.toISOString(),
          capturedAt: revisedAt.toISOString(),
        }),
      })
      .where(and(eq(mentalModels.id, op.modelId), eq(mentalModels.bankId, bankId)))
      .returning({ id: mentalModels.id });
    if (updated.length === 0) {
      this.logger.warn(
        `跳过心智模型修订：modelId ${op.modelId} 更新未生效`,
      );
      return false;
    }
    return true;
  }

  private async readSourceContent(
    tx: ReflectTx,
    network: string,
    sourceId: string,
    bankId: string,
  ): Promise<string | null> {
    if (network === 'world_facts') {
      const rows = await tx
        .select({ content: worldFacts.content })
        .from(worldFacts)
        .where(and(eq(worldFacts.id, sourceId), eq(worldFacts.bankId, bankId)));
      return rows.length > 0 ? rows[0].content : null;
    }
    if (network === 'experiences') {
      const rows = await tx
        .select({ content: experiences.content })
        .from(experiences)
        .where(
          and(eq(experiences.id, sourceId), eq(experiences.bankId, bankId)),
        );
      return rows.length > 0 ? rows[0].content : null;
    }
    if (network === 'observations') {
      const rows = await tx
        .select({ content: observations.statement })
        .from(observations)
        .where(
          and(eq(observations.id, sourceId), eq(observations.bankId, bankId)),
        );
      return rows.length > 0 ? rows[0].content : null;
    }
    return null;
  }

  private async deleteSourceRow(
    tx: ReflectTx,
    network: string,
    sourceId: string,
    bankId: string,
  ): Promise<number> {
    if (network === 'world_facts') {
      const deleted = await tx
        .delete(worldFacts)
        .where(and(eq(worldFacts.id, sourceId), eq(worldFacts.bankId, bankId)))
        .returning({ id: worldFacts.id });
      return deleted.length;
    }
    if (network === 'experiences') {
      const deleted = await tx
        .delete(experiences)
        .where(
          and(eq(experiences.id, sourceId), eq(experiences.bankId, bankId)),
        )
        .returning({ id: experiences.id });
      return deleted.length;
    }
    if (network === 'observations') {
      const deleted = await tx
        .delete(observations)
        .where(
          and(eq(observations.id, sourceId), eq(observations.bankId, bankId)),
        )
        .returning({ id: observations.id });
      return deleted.length;
    }
    return 0;
  }
}

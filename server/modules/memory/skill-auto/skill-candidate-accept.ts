/**
 * 建卡候选接受入库（v1.49.0）：自动链路（mode=auto）与人工评审共用同一入口。
 *
 * 唯一入库路径仍是 `retain/skill-card-write.ts` 的 writeSkillCard（同名归并 +
 * 23505 转归并 + 融合前像 + tagSkillCardNetwork + M4 计量全部复用），本文件只做三件事：
 * 1. 草稿 → RetainExecuteParams（content 拼成可检索文本 + skillCard 结构化载荷）；
 * 2. 自建 retain_audit 审计行（writeSkillCard 收口时会把它从 processing 写成 ok）；
 * 3. 新建卡按 seedEta 先验回填 η（只有 version=1 的新卡才写，归并卡保留原 η）。
 */
import {
  BadRequestException,
  NotFoundException,
  type Logger,
} from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { retainAudit, skillCards } from '@server/database/schema';
import type { SkillCardDraft } from '@shared/api.interface';
import type { AiService } from '../ai.service';
import type { NewMemoryRef } from '../link-edges.shared';
import { clamp01, sha256Hex } from '../memory-primitives';
import type { RetainExecuteParams, SkillAutoMeta } from '../retain/acceptance';
import { writeSkillCard } from '../retain/skill-card-write';
import { sanitizeUtf8 } from '../text-sanitize';
import type { UsageMetricsService } from '../usage-metrics.service';

/** 候选入库所需依赖（与 retain.service 的 skillCardDeps() 同构） */
export interface SkillCandidateAcceptDeps {
  db: PostgresJsDatabase;
  logger: Logger;
  aiService: AiService;
  metricsService: UsageMetricsService;
  /** 增量建边钩子：内部已吞掉失败，不影响写入结果 */
  buildLinks: (bankId: string, refs: NewMemoryRef[]) => Promise<void>;
}

export interface SkillCandidateAcceptInput {
  candidateId: string;
  draft: SkillCardDraft;
  /** 落库时的分类器快照（原样进 provenance） */
  classifier: Record<string, unknown>;
  /** 证据快照（episodeIds / toolWhitelist），进 evidence 新列 */
  evidence: Record<string, unknown>;
  /** 归并目标卡名：提供时按该名字命中同名归并（草稿名不变） */
  targetCardName?: string;
  /** 新建卡初始 η 先验（归并卡不写） */
  seedEta?: number;
}

export interface SkillCandidateAcceptOutcome {
  skillId: string;
  version: number;
  /** 是否命中同名归并（version > 1） */
  merged: boolean;
}

/** 单步描述：step 必填，detail/tool/onFail 合并进 detail 便于注入 */
function procedureOf(
  draft: SkillCardDraft,
): { step: string; detail?: string }[] {
  return draft.steps.map(
    (step: SkillCardDraft['steps'][number]): { step: string; detail?: string } => {
      const extras: string[] = [];
      if (step.detail !== undefined && step.detail.length > 0) {
        extras.push(step.detail);
      }
      if (step.tool !== undefined && step.tool.length > 0) {
        extras.push(`工具：${step.tool}`);
      }
      if (step.onFail !== undefined && step.onFail.length > 0) {
        extras.push(`失败时：${step.onFail}`);
      }
      return extras.length > 0
        ? { step: step.step, detail: extras.join('；') }
        : { step: step.step };
    },
  );
}

/** 入 world_facts 的可检索文本：卡名 + 触发条件 + 步骤（保召回可见） */
function cardContentOf(draft: SkillCardDraft, name: string): string {
  const lines: string[] = [`技能卡：${name}`];
  if (draft.trigger.length > 0) {
    lines.push(`触发条件：${draft.trigger.join('；')}`);
  }
  if (draft.preconditions.length > 0) {
    lines.push(`前置条件：${draft.preconditions.join('；')}`);
  }
  if (draft.steps.length > 0) {
    lines.push('执行步骤：');
    draft.steps.forEach(
      (step: SkillCardDraft['steps'][number], index: number): void => {
        lines.push(`${index + 1}. ${step.step}`);
      },
    );
  }
  return sanitizeUtf8(lines.join('\n')).slice(0, 4000);
}

/**
 * 自动卡审计行：writeSkillCard 收口时会以 `status IN (processing, extracting)`
 * 为守卫把它写成 ok，故此处必须落 processing。
 * hash 混入 candidateId：该通道没有 content_hash 幂等语义（每次入库都写新记忆），
 * 只借审计行做留痕，横向内容相同的候选不应互相顶掉。
 */
async function createAutogenAudit(
  deps: SkillCandidateAcceptDeps,
  bankId: string,
  candidateId: string,
  content: string,
): Promise<string> {
  const rows = await deps.db
    .insert(retainAudit)
    .values({
      bankId,
      source: 'skill-autogen',
      rawDigest: content.slice(0, 200),
      hash: sha256Hex(`${bankId}\n${candidateId}\n${content}`),
      status: 'processing',
      detail: '技能卡自动生成：候选接受入库',
    })
    .returning({ id: retainAudit.id });
  const auditId = rows[0]?.id;
  if (auditId === undefined) {
    throw new BadRequestException('自动卡审计行创建失败');
  }
  return auditId;
}

/** 候选草稿 → 自动卡入库参数（origin 固定 auto，provenance 由调用方给定） */
export function buildCandidateRetainParams(
  bankId: string,
  input: SkillCandidateAcceptInput,
  name: string,
  content: string,
): RetainExecuteParams {
  const draft = input.draft;
  const autoMeta: SkillAutoMeta = {
    origin: 'auto',
    provenance: {
      candidateId: input.candidateId,
      classifier: {
        action:
          typeof input.classifier.action === 'string'
            ? input.classifier.action
            : 'create',
        reason:
          typeof input.classifier.reason === 'string'
            ? input.classifier.reason
            : '',
      },
      ...(input.seedEta !== undefined ? { seedEta: input.seedEta } : {}),
    },
    draft: {
      trigger: draft.trigger,
      preconditions: draft.preconditions,
      verification: draft.verification,
      invalidators: draft.invalidators,
      evidence: input.evidence,
    },
  };
  return {
    bankId,
    source: 'skill-autogen',
    content,
    skillCard: {
      name,
      invocationGuide: draft.trigger.join('；'),
      procedure: procedureOf(draft),
      parameters: draft.parameters,
      examples: draft.examples,
      decisionGuidance: {
        preference: draft.preference,
        antiPattern: draft.antiPattern,
      },
    },
    autoMeta,
  };
}

/**
 * 候选入库：建审计行 → writeSkillCard → 回读卡片 → 新卡回填 η 先验。
 * 入库失败时把审计行置 failed 后原样抛出（候选状态由调用方保持在 pending）。
 */
export async function acceptSkillCandidate(
  deps: SkillCandidateAcceptDeps,
  bankId: string,
  input: SkillCandidateAcceptInput,
): Promise<SkillCandidateAcceptOutcome> {
  const name = sanitizeUtf8(input.targetCardName ?? input.draft.name).trim();
  if (name.length === 0) {
    throw new BadRequestException('候选草稿缺少可用名称');
  }
  const content = cardContentOf(input.draft, name);
  const auditId = await createAutogenAudit(
    deps,
    bankId,
    input.candidateId,
    content,
  );
  const req = buildCandidateRetainParams(bankId, input, name, content);
  try {
    await writeSkillCard(deps, req, auditId);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await deps.db
      .update(retainAudit)
      .set({ status: 'failed', detail: `自动建卡入库失败：${reason}`.slice(0, 500) })
      .where(eq(retainAudit.id, auditId));
    deps.logger.error(
      `自动建卡入库失败 bankId=${bankId} candidateId=${input.candidateId} name=${name}`,
      error instanceof Error ? error.stack : String(error),
    );
    throw error;
  }

  const cardRows = await deps.db
    .select({ id: skillCards.id, version: skillCards.version })
    .from(skillCards)
    .where(
      and(
        eq(skillCards.bankId, bankId),
        sql`lower(${skillCards.name}) = lower(${name})`,
      ),
    )
    .limit(1);
  const card = cardRows[0];
  if (card === undefined) {
    throw new NotFoundException(`技能卡写入后回读失败：${name}`);
  }

  // 只有新建卡（version=1）写 η 先验；归并卡保留原有 η 与试验计数
  if (card.version === 1 && input.seedEta !== undefined) {
    const updated = await deps.db
      .update(skillCards)
      .set({ eta: clamp01(input.seedEta) })
      .where(and(eq(skillCards.id, card.id), eq(skillCards.version, 1)))
      .returning({ id: skillCards.id });
    if (updated.length === 0) {
      deps.logger.warn(
        `自动卡 η 先验回填未生效（卡已被并发修改）skillId=${card.id}`,
      );
    }
  }

  deps.logger.log(
    `自动建卡入库完成 bankId=${bankId} candidateId=${input.candidateId} ` +
      `skillId=${card.id} name=${name} v${card.version}`,
  );
  return {
    skillId: card.id,
    version: card.version,
    merged: card.version > 1,
  };
}

import { createHash } from 'node:crypto';

import type { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, eq, inArray } from 'drizzle-orm';
import type { RetainResult } from '@shared/api.interface';
import { contentRefs, retainAudit, worldFacts } from '@server/database/schema';
import type { AiService, ExtractedFact, ExtractedMemory } from '../ai.service';
import type { BankDisposition } from '../bank-disposition';
import { bm25TermsOf } from '../bm25-tokenize';
import { readIntEnv } from '@server/common/utils/env';
import { mapLimit } from '@server/common/utils/map-limit';
import type { NewMemoryRef } from '../link-edges.shared';
import {
  estimateTokens,
  type UsageMetricsService,
} from '../usage-metrics.service';
import { prepareContentRefText } from '../content-ref.shared';
import { INFLIGHT_STATUSES, type RetainExecuteParams } from './acceptance';

/** 提取失败被降级为原文存储的单块 */
export interface DegradedChunkText {
  /** 1 起始的块序号 */
  index: number;
  text: string;
}

/** 分块提取合并结果：全部块失败时 merged 为 null */
export interface FoldedExtraction {
  merged: ExtractedMemory | null;
  degradedChunkTexts: DegradedChunkText[];
  lastError: unknown;
}

export interface ChunkExtractionDeps {
  aiService: AiService;
  logger: Logger;
}

/** 二分最大深度：2500 字符块最多切到 4 个子块（共 5 次提取尝试含首次） */
const BISECT_MAX_DEPTH = 2;
/** 二分下限：低于此长度的块失败后不再切分，直接降级 */
const BISECT_MIN_CHARS = 300;
/**
 * 分块提取并发度：块间彼此独立，串行 await 会让多块长文的耗时线性叠加
 * （retain p95 长尾的直接来源之一）；限并发避免一次打满平台 LLM 配额。
 */
const EXTRACT_CHUNK_CONCURRENCY = readIntEnv(
  'RETAIN_CHUNK_CONCURRENCY',
  2,
);

/** 在中点附近找段落/句子边界切半，无边界则按中点硬切 */
export function splitChunkInHalf(text: string): [string, string] {
  const mid: number = Math.floor(text.length / 2);
  const lo: number = Math.floor(text.length * 0.2);
  const hi: number = Math.ceil(text.length * 0.8);
  let bestCut = -1;
  for (let i = lo; i < hi; i += 1) {
    const ch: string = text[i];
    if (ch === '\n' || '。.！？；;'.includes(ch)) {
      const cut = i + 1;
      if (bestCut === -1 || Math.abs(cut - mid) < Math.abs(bestCut - mid)) {
        bestCut = cut;
      }
    }
  }
  const cut = bestCut === -1 ? mid : bestCut;
  return [text.slice(0, cut), text.slice(cut)];
}

/** 同构合并两份提取结果：facts 按 content、relations 按三元组去重，取首个非空发生时间 */
export function mergeExtracted(
  a: ExtractedMemory | null,
  b: ExtractedMemory | null,
): ExtractedMemory | null {
  if (a === null) return b;
  if (b === null) return a;
  const factsMap = new Map<string, ExtractedFact>();
  for (const fact of [...a.facts, ...b.facts]) {
    if (!factsMap.has(fact.content)) factsMap.set(fact.content, fact);
  }
  const relationMap = new Map<string, ExtractedMemory['relations'][number]>();
  for (const rel of [...a.relations, ...b.relations]) {
    relationMap.set(`${rel.src}|${rel.dst}|${rel.relation}`, rel);
  }
  return {
    facts: [...factsMap.values()],
    experiences: [...new Set([...a.experiences, ...b.experiences])],
    entities: [...new Set([...a.entities, ...b.entities])],
    relations: [...relationMap.values()],
    occurredAt: a.occurredAt.length > 0 ? a.occurredAt : b.occurredAt,
  };
}

export interface BisectOutcome {
  result: ExtractedMemory | null;
  /** 二分到底仍失败的子块原文 */
  degradedTexts: string[];
  lastError: unknown;
}

/**
 * 单块提取，失败时二分重提（官方 fact_extraction 输出超长二分的对应实现）：
 * 首次失败 → 切半各自递归提取 → 子块达深度/长度下限仍失败则记入 degradedTexts。
 * 不抛异常，失败全部吸收为返回值。
 */
export async function extractChunkWithBisect(
  deps: ChunkExtractionDeps,
  chunk: string,
  disposition: BankDisposition,
  depth = 0,
  referenceDate?: string,
): Promise<BisectOutcome> {
  const { aiService, logger } = deps;
  try {
    const result = await aiService.extract(chunk, disposition, referenceDate);
    return { result, degradedTexts: [], lastError: null };
  } catch (error) {
    if (depth >= BISECT_MAX_DEPTH || chunk.length < BISECT_MIN_CHARS) {
      logger.error(
        `提取失败且已达二分下限（${chunk.length} 字符，深度=${depth}），该块降级为原文存储`,
        error instanceof Error ? error.stack : String(error),
      );
      return { result: null, degradedTexts: [chunk], lastError: error };
    }
    const [left, right] = splitChunkInHalf(chunk);
    logger.warn(
      `提取失败，二分重提（${chunk.length} 字符 → ${left.length}/${right.length}，深度=${depth + 1}）`,
    );
    // 左右两半彼此独立，并发重提；结果仍按左→右拼接，与串行一致
    const [leftOutcome, rightOutcome]: [BisectOutcome, BisectOutcome] =
      await Promise.all([
        extractChunkWithBisect(deps, left, disposition, depth + 1, referenceDate),
        extractChunkWithBisect(deps, right, disposition, depth + 1, referenceDate),
      ]);
    return {
      result: mergeExtracted(leftOutcome.result, rightOutcome.result),
      degradedTexts: [...leftOutcome.degradedTexts, ...rightOutcome.degradedTexts],
      lastError: rightOutcome.lastError ?? leftOutcome.lastError,
    };
  }
}

/** 逐块提取并合并去重；块间有界并发（结果按块序合并，与串行逐字等价）；
 * 单块失败先二分重提，到底仍失败的子块降级原文，不阻断其他块 */
export async function extractInChunks(
  deps: ChunkExtractionDeps,
  chunks: string[],
  disposition: BankDisposition,
  referenceDate?: string,
): Promise<FoldedExtraction> {
  const factsMap = new Map<string, ExtractedFact>();
  const experiencesSet = new Set<string>();
  const entitiesSet = new Set<string>();
  const relationMap = new Map<
    string,
    { src: string; dst: string; relation: string }
  >();
  const degradedChunkTexts: DegradedChunkText[] = [];
  let lastError: unknown = null;
  let mergedOccurredAt = '';

  const outcomes: BisectOutcome[] = await mapLimit(
    chunks,
    EXTRACT_CHUNK_CONCURRENCY,
    (chunk: string): Promise<BisectOutcome> =>
      extractChunkWithBisect(deps, chunk, disposition, 0, referenceDate),
  );

  for (let i = 0; i < outcomes.length; i += 1) {
    const chunk: string = chunks[i];
    const outcome: BisectOutcome = outcomes[i];
    if (outcome.result !== null) {
      const result: ExtractedMemory = outcome.result;
      for (const fact of result.facts) {
        if (!factsMap.has(fact.content)) {
          factsMap.set(fact.content, fact);
        }
      }
      for (const experience of result.experiences) {
        experiencesSet.add(experience);
      }
      for (const name of result.entities) entitiesSet.add(name);
      for (const rel of result.relations) {
        relationMap.set(`${rel.src}|${rel.dst}|${rel.relation}`, rel);
      }
      if (mergedOccurredAt.length === 0 && result.occurredAt.length > 0) {
        const parsed = new Date(result.occurredAt);
        if (!Number.isNaN(parsed.getTime())) {
          mergedOccurredAt = result.occurredAt;
        }
      }
    }
    if (outcome.degradedTexts.length > 0) {
      for (const subText of outcome.degradedTexts) {
        degradedChunkTexts.push({ index: i + 1, text: subText });
      }
      lastError = outcome.lastError;
    }
  }

  if (degradedChunkTexts.length === chunks.length) {
    return { merged: null, degradedChunkTexts, lastError };
  }

  const merged: ExtractedMemory = {
    facts: [...factsMap.values()],
    experiences: [...experiencesSet],
    entities: [...entitiesSet],
    relations: [...relationMap.values()],
    occurredAt: mergedOccurredAt,
  };
  return { merged, degradedChunkTexts, lastError };
}

export interface DegradedStoreDeps {
  db: PostgresJsDatabase;
  logger: Logger;
  metricsService: UsageMetricsService;
  /** 增量建边钩子：内部已吞掉失败，不影响写入结果 */
  buildLinks: (bankId: string, refs: NewMemoryRef[]) => Promise<void>;
}

/** 降级路径：原文整存 content_refs（M5 offload），网络行只存占位摘要 + refId */
export async function retainDegraded(
  deps: DegradedStoreDeps,
  req: RetainExecuteParams,
  cleanedText: string,
  occurredAt: Date | null,
  error: unknown,
  chunkCount: number,
  auditId: string,
  startedAt: number,
): Promise<RetainResult> {
  const { db, logger } = deps;
  const reason = error instanceof Error ? error.message : String(error);

  // 二次脱敏：受理阶段已扫过一遍，这里是外挂落库的唯一入口，防将来绕过受理直写
  const prepared = prepareContentRefText(cleanedText);
  const contentHash = createHash('sha256').update(prepared.text).digest('hex');
  const refRows = await db
    .insert(contentRefs)
    .values({
      bankId: req.bankId,
      refType: 'degraded_fulltext',
      source: req.source,
      contentHash,
      fulltext: prepared.text,
      charCount: prepared.text.length,
      tokenEstimate: estimateTokens(prepared.text),
      speaker: req.speaker ?? null,
      context: req.context ?? null,
      tags: Array.isArray(req.tags) ? req.tags : [],
    })
    .returning({ id: contentRefs.id });
  const refId = refRows[0].id;
  const placeholder = `[ref:${refId}] 降级原文整存 ${cleanedText.length} 字符，全文存于 content_refs，可用 GET /openapi/memory/agents/<agentId>/content-ref?refId=${refId} 取回`;
  const degradedRows = await db
    .insert(worldFacts)
    .values({
      bankId: req.bankId,
      content: placeholder,
      source: req.source,
      occurredAt,
      entities: [] as string[],
      entitiesBackfilledAt: new Date(),
      bm25Terms: bm25TermsOf(placeholder),
      refId,
      speaker: req.speaker ?? null,
      context: req.context ?? null,
      tags: Array.isArray(req.tags) ? req.tags : [],
    })
    .returning({ id: worldFacts.id });
  const degradedFactId: string | undefined = degradedRows[0]?.id;
  if (degradedFactId !== undefined) {
    await deps.buildLinks(req.bankId, [
      {
        id: degradedFactId,
        network: 'world_fact',
        occurredAt: occurredAt === null ? null : occurredAt.toISOString(),
        skipSemantic: true,
      },
    ]);
  }

  // M4 观测行：降级收口（旁路，不阻塞返回）
  void deps.metricsService
    .recordObserve('retain_observe', {
      durationMs: Date.now() - startedAt,
      detail: `降级原文整存 facts 1 experiences 0 refId=${refId}`,
    })
    .catch(() => undefined);

  const auditUpdated = await db
    .update(retainAudit)
    .set({
      status: 'degraded',
      detail: `分块 ${chunkCount} 提取全部失败，原文整段落库（refId=${refId}，外挂已脱敏 hits=${prepared.redactedHits}）：${reason}${
        req.taskId ? `；taskId=${req.taskId}` : ''
      }`.slice(0, 500),
    })
    .where(
      and(
        eq(retainAudit.id, auditId),
        inArray(retainAudit.status, INFLIGHT_STATUSES),
      ),
    )
    .returning({ id: retainAudit.id });
  if (auditUpdated.length === 0) {
    logger.warn(`降级审计 ${auditId} 更新未生效（已被接替或状态已流转）`);
  }
  return {
    auditId,
    degraded: true,
    chunks: chunkCount,
    extracted: {
      facts: [cleanedText],
      experiences: [],
      entities: [],
      relations: [],
    },
  };
}

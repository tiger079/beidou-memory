import { Logger } from '@nestjs/common';
import { readIntEnv } from '@server/common/utils/env';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import type { MemoryItem, RerankItem, RrfEntry } from '@shared/api.interface';
import {
  loadAbsorbedFactIds,
  loadSkillSourceIds,
  type AbsorptionPair,
} from '../skill-source.shared';
import { estimateTokens } from '../usage-metrics.service';
import { effectiveDate, type MemoryRowData } from './recall.shared';

/** 重排输入中单条记忆内容的截断长度 */
const RERANK_CONTENT_MAX = 300;
/** 去重插件送入的候选上限（按排名取前 N，控制提示词体积） */
export const DEDUP_CANDIDATE_LIMIT = 20;
/** 去重输入中单条记忆内容的截断长度 */
const DEDUP_CONTENT_MAX = 200;
/** recency 线性衰减窗口（天），超出视为 0 */
const RECENCY_WINDOW_DAYS = 365;
/** recency 乘性因子强度：最终分 = base * (1 + ALPHA * (recency - 0.5)) */
const RECENCY_ALPHA = 0.3;
/** 会话多样性上限：同一来源（source/taskId）在融合出口最多占据的条数，超出顺延尾部 */
const DIVERSITY_MAX_PER_SOURCE = 3;
/** 粗日期（month/year）recency 封顶值：防止粗归一化日期虚高霸榜 */
const COARSE_DATE_RECENCY_CAP = 0.5;
/** observation proof boost 幅度上限（±5%） */
const PROOF_BOOST_MAX = 0.05;
/** 返回条数上限（env RECALL_ITEM_LIMIT 可调，缺省 8 与历史一致） */
export const ITEM_LIMIT = readIntEnv('RECALL_ITEM_LIMIT', 8);
/** 保底裁剪后的最短正文长度：低于此长度不再裁剪，整条保底并标记超预算 */
const MIN_CLIPPED_CHARS = 20;
const CLIP_SUFFIX = '…';

/** observation proof boost：佐证越多越可信，幅度封顶 ±5% */
function proofBoost(proofCount: number): number {
  return 1 + PROOF_BOOST_MAX * Math.tanh((proofCount - 1) / 3);
}

/** recency 乘性因子：无时间线索时为 1；越新越接近 1+ALPHA/2，越旧越接近 1-ALPHA/2 */
function recencyMultiplier(occurredAt: Date | null): number {
  if (occurredAt === null) return 1;
  const daysAgo = (Date.now() - occurredAt.getTime()) / 86400000;
  if (daysAgo <= 0) return 1 + RECENCY_ALPHA * 0.5;
  const recency = Math.max(0, 1 - daysAgo / RECENCY_WINDOW_DAYS);
  return 1 + RECENCY_ALPHA * (recency - 0.5);
}

/** 重排输入候选文本：按融合序逐条带日期与网络标注，内容超长截断 */
export function buildRerankCandidateText(
  rrf: RrfEntry[],
  metaById: Map<string, MemoryRowData>,
): string {
  return rrf
    .map((e: RrfEntry) => {
      const meta = metaById.get(e.id);
      const effective = effectiveDate(meta);
      const datePart = effective
        ? ` [Date: ${effective.toISOString().slice(0, 10)}]`
        : '';
      const content =
        e.content.length > RERANK_CONTENT_MAX
          ? `${e.content.slice(0, RERANK_CONTENT_MAX)}…`
          : e.content;
      return `[${e.id}] (${e.network})${datePart} ${content}`;
    })
    .join('\n');
}

/**
 * 应用 LLM 重排结果：按 LLM 顺序重排候选，
 * prune 开启时未被 LLM 返回的候选视为低相关直接剪除，关闭时保留在重排结果之后
 */
export function applyRerankOrder(
  rrf: RrfEntry[],
  ranked: { id: string; reason: string }[],
  prune: boolean,
): { ordered: RrfEntry[]; rerank: RerankItem[] } {
  const byId = new Map(rrf.map((e: RrfEntry) => [e.id, e]));
  const rankedEntries: RrfEntry[] = [];
  const rankedItems: RerankItem[] = [];
  const seen = new Set<string>();
  for (const rk of ranked) {
    const entry = byId.get(rk.id);
    if (!entry) continue;
    rankedEntries.push(entry);
    rankedItems.push({
      id: rk.id,
      network: entry.network,
      content: entry.content,
      reason: rk.reason,
    });
    seen.add(rk.id);
  }
  const rest = rrf.filter((e: RrfEntry) => !seen.has(e.id));
  return {
    ordered: prune ? rankedEntries : [...rankedEntries, ...rest],
    rerank: rankedItems,
  };
}

/** 未重排时用 recency 乘性因子微调 RRF 顺序（粗日期封顶 + observation proof boost） */
export function applyRecencyAdjustment(
  ordered: RrfEntry[],
  metaById: Map<string, MemoryRowData>,
): RrfEntry[] {
  return ordered
    .map((e: RrfEntry) => {
      const meta = metaById.get(e.id);
      let recency = recencyMultiplier(effectiveDate(meta));
      const precision = meta?.datePrecision;
      if (
        (precision === 'month' || precision === 'year') &&
        recency > COARSE_DATE_RECENCY_CAP
      ) {
        recency = COARSE_DATE_RECENCY_CAP;
      }
      const proof =
        meta?.network === 'observation'
          ? proofBoost(meta.proofCount ?? 1)
          : 1;
      return { ...e, score: e.score * recency * proof };
    })
    .sort((a: RrfEntry, b: RrfEntry) => b.score - a.score);
}

/**
 * 吸收对豁免：LLM 把「事实 + 吸收它的观察」判为重复时保留双方——
 * 观察是归纳、事实是原始证据，属互补不是重复（v1.37.2，实测误剔 -30pp）。
 * 只按候选窗内真实吸收对（pairs）判定：drop 命中对内任一侧即双侧豁免；
 * 真重复（两条同源事实、无吸收关系的观察）不受影响。
 */
export function applyAbsorptionExemption(
  dropIds: Set<string>,
  pairs: AbsorptionPair[],
): Set<string> {
  if (dropIds.size === 0 || pairs.length === 0) return dropIds;
  const exempt = new Set<string>();
  for (const pair of pairs) {
    if (dropIds.has(pair.factId) || dropIds.has(pair.obsId)) {
      exempt.add(pair.factId);
      exempt.add(pair.obsId);
    }
  }
  if (exempt.size === 0) return dropIds;
  return new Set([...dropIds].filter((id: string) => !exempt.has(id)));
}

/** 去重：取排名前 N 候选送 LLM 判重，剔除重复项（保留排名更高者） */
export async function dedupEntries(
  ordered: RrfEntry[],
  dedup: (lines: string) => Promise<string[]>,
  logger: Logger,
  absorptionPairs: AbsorptionPair[] = [],
): Promise<RrfEntry[]> {
  const candidates = ordered.slice(0, DEDUP_CANDIDATE_LIMIT);
  if (candidates.length < 2) return ordered;
  const lines = candidates
    .map(
      (e: RrfEntry) =>
        `[${e.id}] ${
          e.content.length > DEDUP_CONTENT_MAX
            ? `${e.content.slice(0, DEDUP_CONTENT_MAX)}…`
            : e.content
        }`,
    )
    .join('\n');
  try {
    const rawDrop = new Set(await dedup(lines));
    const dropIds = applyAbsorptionExemption(rawDrop, absorptionPairs);
    if (dropIds.size < rawDrop.size) {
      logger.log(
        `去重吸收对豁免：保留 ${rawDrop.size - dropIds.size} 条被误判的事实/观察互补对`,
      );
    }
    if (dropIds.size === 0) return ordered;
    const kept = ordered.filter((e: RrfEntry) => !dropIds.has(e.id));
    return kept.length > 0 ? kept : ordered;
  } catch (error) {
    logger.warn(
      `去重插件调用失败，保留原候选: ${
        error instanceof Error ? error.stack : String(error)
      }`,
    );
    return ordered;
  }
}

/**
 * 过滤已被观察吸收的原始事实；剔除后用融合候选回填空位，
 * 输出预算不因过滤缩水；过滤后为空时保留原候选
 */
export async function filterAbsorbedFacts(
  db: PostgresJsDatabase,
  bankIds: string[],
  ordered: RrfEntry[],
  pool: RrfEntry[],
): Promise<RrfEntry[]> {
  const candidateIds: string[] = [
    ...new Set(
      [...ordered, ...pool].map((e: RrfEntry) => e.id),
    ),
  ];
  if (candidateIds.length === 0) return ordered;
  const absorbed: Set<string> = await loadAbsorbedFactIds(
    db,
    bankIds,
    candidateIds,
  );
  if (absorbed.size === 0) return ordered;
  const skillSourceIds: Set<string> = await loadSkillSourceIds(
    db,
    bankIds,
    candidateIds,
  );
  const isAbsorbed = (e: RrfEntry): boolean =>
    e.network === 'world_fact' &&
    absorbed.has(e.id) &&
    !skillSourceIds.has(e.id);
  const kept = ordered.filter((e: RrfEntry) => !isAbsorbed(e));
  if (kept.length === 0) return ordered;
  const target = ordered.length;
  const present = new Set(kept.map((e: RrfEntry) => e.id));
  for (const entry of pool) {
    if (kept.length >= target) break;
    if (present.has(entry.id) || isAbsorbed(entry)) continue;
    kept.push(entry);
    present.add(entry.id);
  }
  return kept;
}

/**
 * 会话多样性（S1）：融合出口按来源（source/taskId）计数截断，
 * 超限条目顺延尾部补位；无分组键（observations 等）不受限
 */
export function diversifyBySource(
  entries: RrfEntry[],
  metaById: Map<string, MemoryRowData>,
): RrfEntry[] {
  const counts = new Map<string, number>();
  const head: RrfEntry[] = [];
  const tail: RrfEntry[] = [];
  for (const entry of entries) {
    const key = metaById.get(entry.id)?.diversityKey ?? null;
    if (key === null) {
      head.push(entry);
      continue;
    }
    const used = counts.get(key) ?? 0;
    if (used < DIVERSITY_MAX_PER_SOURCE) {
      counts.set(key, used + 1);
      head.push(entry);
    } else {
      tail.push(entry);
    }
  }
  return [...head, ...tail];
}

export interface TokenBudgetOutcome {
  kept: RrfEntry[];
  usedTokens: number;
  truncated: boolean;
  itemLimitHit: boolean;
  /** 保底条目短到无法再裁剪、整条超发时置 true */
  budgetExceeded: boolean;
  /** 保底首条正文按预算裁剪过（内容非全文，调用方需知悉） */
  clipped: boolean;
  /** 因预算不足被排除的候选条数（不含保底裁剪的那条） */
  skippedByBudget: number;
}

/**
 * token 预算截断：按排名顺序整条吃预算，遇到第一条放不下即停止（排名序下
 * 继续扫描只会捞进低排名的短条目，让输出与排名脱节，故 break 而非 continue）。
 * 一条都放不下时保底返回首条：按预算裁剪正文（clipped），正文短到无法再裁
 * 才整条超发（budgetExceeded）。三种截断原因与裁剪事实均显式标记。
 */
export function applyTokenBudget(
  ordered: RrfEntry[],
  tokenBudget: number,
): TokenBudgetOutcome {
  const kept: RrfEntry[] = [];
  let usedTokens = 0;
  let truncated = false;
  let itemLimitHit = false;
  let skippedByBudget = 0;
  for (const entry of ordered) {
    if (kept.length >= ITEM_LIMIT) {
      itemLimitHit = true;
      break;
    }
    const cost: number = estimateTokens(entry.content);
    if (usedTokens + cost > tokenBudget) {
      truncated = true;
      skippedByBudget = ordered.length - kept.length;
      break;
    }
    usedTokens += cost;
    kept.push(entry);
  }
  let budgetExceeded = false;
  let clipped = false;
  if (kept.length === 0 && ordered.length > 0) {
    const first: RrfEntry = ordered[0];
    const fullCost: number = estimateTokens(first.content);
    // 预算可容纳的字符数（estimateTokens 为 ceil(len/2)，留 1 字符给省略号）
    const affordableChars: number = tokenBudget * 2 - CLIP_SUFFIX.length;
    if (fullCost > tokenBudget && affordableChars >= MIN_CLIPPED_CHARS) {
      const clippedContent: string =
        first.content.slice(0, affordableChars) + CLIP_SUFFIX;
      kept.push({ ...first, content: clippedContent });
      usedTokens = estimateTokens(clippedContent);
      clipped = true;
      budgetExceeded = usedTokens > tokenBudget;
    } else {
      kept.push(first);
      usedTokens = fullCost;
      budgetExceeded = usedTokens > tokenBudget;
    }
    truncated = true;
    skippedByBudget = ordered.length - 1;
  }
  return {
    kept,
    usedTokens,
    truncated,
    itemLimitHit,
    budgetExceeded,
    clipped,
    skippedByBudget,
  };
}

export interface MemoryItemBuildOptions {
  /** M1：门槛跳过重排（全部条目显式低相关标记，不静默丢弃） */
  gateSkipped: boolean;
  /** 重排是否实际生效（按位置衰减分标记低相关） */
  rerankApplied: boolean;
  gateEnabled: boolean;
  gateMinScore: number;
}

/** 组装返回条目（含 M1 低相关标记，条目数不因标记减少） */
export function buildMemoryItems(
  kept: RrfEntry[],
  metaById: Map<string, MemoryRowData>,
  opts: MemoryItemBuildOptions,
): { items: MemoryItem[]; lowMarked: number } {
  let lowMarked = 0;
  const items: MemoryItem[] = kept.map((entry: RrfEntry, index: number) => {
    const row = metaById.get(entry.id);
    const item: MemoryItem = {
      id: entry.id,
      network: entry.network,
      content: entry.content,
      sourceRef: row?.sourceRef ?? null,
      occurredAt: row?.occurredAt ? row.occurredAt.toISOString() : null,
      createdAt: row?.createdAt ? row.createdAt.toISOString() : undefined,
      confidence: row?.confidence ?? null,
      entities: row?.entities ?? [],
      refId: row?.refId ?? null,
      speaker: row?.speaker ?? null,
      tags: row?.tags ?? [],
      context: row?.context ?? null,
    };
    if (opts.gateSkipped) {
      item.lowRelevance = true;
      lowMarked += 1;
    } else if (opts.rerankApplied) {
      const posScore = 1 - index / kept.length;
      const low = opts.gateEnabled && posScore < opts.gateMinScore;
      item.lowRelevance = low;
      if (low) lowMarked += 1;
    }
    return item;
  });
  return { items, lowMarked };
}

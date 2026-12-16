/**
 * L5 矛盾巡检的候选预筛（v1.94.3 起两段带）。
 *
 * 旧实现只取 embedding 距离 [0.45, 0.7] 的「中间带」，恰好把最典型的矛盾形态排除在外：
 * 同一条业务规则改一个数字或星期（「每周三」vs「每周四」实测距离 **0.055**、
 * 「提前 3 个工作日」vs「提前 5 个工作日」实测 **0.099**）文本几乎相同，
 * 距离远低于 0.45，永远进不了候选。这类「近重复但实质冲突」正是巡检主要目标。
 *
 * 现规则：近带 [nearMinDist, minDist) 优先占用 `maxPairs` 预算（高命中率），
 * 中间带 [minDist, maxDist] 填剩余额度；归一化后文本完全相同的两条直接剔除
 * （那是重复而不是矛盾，由 M3 去重负责）。
 */
import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { readFloatEnv, readIntEnv } from '@server/common/utils/env';

export interface ContradictionParams {
  windowDays: number;
  maxPairs: number;
  sampleRows: number;
  batchSize: number;
  minPool: number;
  /** 近带上界兼中间带下界：距离小于它视为「近似文本」，高置信矛盾来源 */
  minDist: number;
  /** 近带下界：低于它视为同一条记忆的重复表述，不送判 */
  nearMinDist: number;
  maxDist: number;
  bankTimeoutMs: number;
}

export const CONTRADICTION_DEFAULTS: ContradictionParams = {
  /** 候选时间窗口（天），对齐 M3 */
  windowDays: 90,
  /** 预筛对数上限（实测 40 对/批约 50s，保守 120s 预算） */
  maxPairs: 40,
  sampleRows: 200,
  batchSize: 40,
  /**
   * 候选池不足此数跳过（省 LLM 调用）。原值 8 会让「10 条以内事实」的小库
   * 永远静默跳过（8 条事实最多 28 对，扣掉距离带后往往不足 8 对）。
   */
  minPool: 3,
  minDist: 0.45,
  nearMinDist: 0.02,
  maxDist: 0.7,
  bankTimeoutMs: 120000,
};

export function readContradictionParams(): ContradictionParams {
  return {
    windowDays: readIntEnv(
      'CONTRADICTION_WINDOW_DAYS',
      CONTRADICTION_DEFAULTS.windowDays,
    ),
    maxPairs: readIntEnv('CONTRADICTION_MAX_PAIRS', CONTRADICTION_DEFAULTS.maxPairs),
    sampleRows: readIntEnv(
      'CONTRADICTION_SAMPLE_ROWS',
      CONTRADICTION_DEFAULTS.sampleRows,
    ),
    batchSize: readIntEnv(
      'CONTRADICTION_BATCH_SIZE',
      CONTRADICTION_DEFAULTS.batchSize,
    ),
    minPool: readIntEnv('CONTRADICTION_MIN_POOL', CONTRADICTION_DEFAULTS.minPool),
    minDist: readFloatEnv(
      'CONTRADICTION_MIN_DIST',
      CONTRADICTION_DEFAULTS.minDist,
      2,
    ),
    nearMinDist: readFloatEnv(
      'CONTRADICTION_NEAR_MIN_DIST',
      CONTRADICTION_DEFAULTS.nearMinDist,
      2,
    ),
    maxDist: readFloatEnv(
      'CONTRADICTION_MAX_DIST',
      CONTRADICTION_DEFAULTS.maxDist,
      2,
    ),
    bankTimeoutMs: readIntEnv(
      'CONTRADICTION_BANK_TIMEOUT_MS',
      CONTRADICTION_DEFAULTS.bankTimeoutMs,
    ),
  };
}

export interface PrescreenPair {
  aId: string;
  aContent: string;
  aOccurredAt: Date | string | null;
  bId: string;
  bContent: string;
  bOccurredAt: Date | string | null;
}

interface RawPrescreenRow {
  a_id: string;
  a_content: string;
  a_occurred_at: Date | string | null;
  b_id: string;
  b_content: string;
  b_occurred_at: Date | string | null;
}

/** 只抹掉空白与常见标点，保留数字/星期等可能冲突的字面 */
export function normalizeStatement(text: string): string {
  return text.replace(/[\s，。、；：！？,.;:!?（）()【】"'“”‘’]/gu, '');
}

export async function prescreenPairs(
  db: PostgresJsDatabase,
  bankId: string,
  params: ContradictionParams,
): Promise<PrescreenPair[]> {
  const cutoffIso: string = new Date(
    Date.now() - params.windowDays * 86400000,
  ).toISOString();

  const raw = await db.execute(sql`
    SELECT a.id AS a_id, a.content AS a_content, a.occurred_at AS a_occurred_at,
           b.id AS b_id, b.content AS b_content, b.occurred_at AS b_occurred_at
    FROM (
      SELECT id, content, occurred_at, embedding
      FROM world_facts
      WHERE bank_id = ${bankId}
        AND _created_at >= ${cutoffIso}
        AND embedding IS NOT NULL
      ORDER BY random()
      LIMIT ${params.sampleRows}
    ) a
    JOIN world_facts b
      ON b.bank_id = ${bankId} AND b.id > a.id
    WHERE b._created_at >= ${cutoffIso}
      AND b.embedding IS NOT NULL
      AND (a.embedding <=> b.embedding) >= ${params.nearMinDist}
      AND (a.embedding <=> b.embedding) <= ${params.maxDist}
    ORDER BY
      CASE WHEN (a.embedding <=> b.embedding) < ${params.minDist} THEN 0 ELSE 1 END,
      random()
    LIMIT ${params.maxPairs}
  `);
  const rows = raw as unknown as RawPrescreenRow[];
  return rows
    .map(
      (row: RawPrescreenRow): PrescreenPair => ({
        aId: row.a_id,
        aContent: row.a_content,
        aOccurredAt: row.a_occurred_at,
        bId: row.b_id,
        bContent: row.b_content,
        bOccurredAt: row.b_occurred_at,
      }),
    )
    .filter(
      (pair: PrescreenPair) =>
        normalizeStatement(pair.aContent) !== normalizeStatement(pair.bContent),
    );
}

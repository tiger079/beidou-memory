/**
 * 链接层构造器共享原语：常量、类型、舍入与环境阈值、有度并发工具。
 * 四族构造器（temporal / semantic / entity-causal）、统计、运行记录共用，
 * 避免各文件各自维护一份口径。
 */
import type { LinkBuildSwitches } from '@shared/api.interface';
import type { LinkFamily } from '@shared/relation-taxonomy';
import { readFloatEnv } from '@server/common/utils/env';

/** 三张记忆网络表（raw SQL 表名 + 契约网络名） */
export const MEMORY_TABLES = [
  { sqlName: 'world_facts', network: 'world_fact' },
  { sqlName: 'experiences', network: 'experience' },
  { sqlName: 'observations', network: 'observation' },
] as const;

/** 语义阈值抽样锚点总量上限（小库全取） */
export const ANCHOR_SAMPLE_MAX = 200;
/** 单批锚点 / 近邻查询并发度 */
export const SEMANTIC_QUERY_CONCURRENCY = 12;
/** 语义边构造：按 id 游标分批行数 */
export const SEMANTIC_ROW_BATCH = 500;
/** 实体边构造：relations 行并发批大小 */
export const ENTITY_RELATION_CONCURRENCY = 20;
/** 每侧每表取最新记忆条数 */
export const SIDE_PER_TABLE_LIMIT = 4;
/** 每侧参与笛卡尔积的记忆上限（≤4×4=16 边/关系） */
export const SIDE_TOTAL_LIMIT = 4;
/** 阈值下限保底 */
export const THRESHOLD_FLOOR = 0.05;
/** 库内无 embedding 样本时的回退阈值（实测相关/无关文本拐点） */
export const THRESHOLD_FALLBACK = 0.6;
/** 覆盖率告警阈值（百分比，低于此值且 memoryTotal>0 时 linkStats 返回 coverageWarning） */
export const LINK_COVERAGE_WARN_THRESHOLD = 90;

/** running 孤儿判定缺省阈值：超过 10 分钟无心跳/无终态视为进程已死 */
export const STALE_RUN_MINUTES = 10;

/**
 * 分族孤儿判定阈值（分钟）：semantic 单族实测可达 32 分钟，
 * 统一 10 分钟会把正常长跑误杀（重启时 cleanupStaleRuns 误置 failed）。
 * 配合批内心跳续期（refreshRunHeartbeat 写 _updated_at），
 * 这里只作「心跳也停了」的兜底上限，取值须显著大于单批耗时。
 */
export const STALE_RUN_MINUTES_BY_FAMILY: Record<string, number> = {
  entity: STALE_RUN_MINUTES,
  causal: STALE_RUN_MINUTES,
  temporal: STALE_RUN_MINUTES,
  semantic: 180,
};

/** 该族的孤儿判定阈值（未知族回退缺省） */
export const staleRunMinutesOf = (family: string): number =>
  STALE_RUN_MINUTES_BY_FAMILY[family] ?? STALE_RUN_MINUTES;

/** 执行序：实体/因果优先（历史上 semantic 挂死导致后两族永远轮不到） */
export const FAMILY_EXECUTION_ORDER: LinkFamily[] = [
  'entity',
  'causal',
  'temporal',
  'semantic',
];

export interface EmbeddingRow {
  id: string;
  embedding: string;
}

export interface ThresholdStats {
  sampleSize: number;
  median: number;
  p90: number;
  chosen: number;
}

export interface EmbeddingCountRow {
  sqlName: string;
  total: number;
}

export interface RelationRow {
  src: string;
  dst: string;
  relation: string;
  relationType: string | null;
  linkFamily: string | null;
  validFrom: Date | null;
}

/** 构建目标库行（banks 投影） */
export interface LinkBuildBankRow {
  id: string;
  name: string;
  recallGraphEnabled: boolean;
  linkIncrementalOnRetain: boolean;
  linkSemanticThreshold: number | null;
}

export const round2 = (value: number): number =>
  Math.round(value * 100) / 100;
export const round4 = (value: number): number =>
  Math.round(value * 10000) / 10000;
export const round1 = (value: number): number =>
  Math.round(value * 10) / 10;

/** 环境变量显式阈值（未设置或非法返回 null） */
export function envThreshold(): number | null {
  const value: number = readFloatEnv(
    'LINK_SEMANTIC_THRESHOLD',
    0,
    Number.POSITIVE_INFINITY,
  );
  return value > 0 ? value : null;
}

export const isLinkBuildSwitches = (v: unknown): v is LinkBuildSwitches => {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.recallGraphEnabled === 'boolean' &&
    typeof o.linkIncrementalOnRetain === 'boolean' &&
    (typeof o.linkSemanticThreshold === 'number' ||
      o.linkSemanticThreshold === null)
  );
};

/** 有度并发：每批 batchSize 个并行 */
export async function runBatched<T>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  for (let offset = 0; offset < items.length; offset += batchSize) {
    const slice = items.slice(offset, offset + batchSize);
    await Promise.all(slice.map((item: T) => worker(item)));
  }
}

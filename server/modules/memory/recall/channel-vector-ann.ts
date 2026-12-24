/**
 * 影子列 ANN 查询（自部署专属能力）。
 *
 * 形态归属：**shared 中的自部署钩子**。只 import `ann-shadow.config` 的类型与
 * 配置读取（纯环境变量，无副作用）；**托管分支永不激活**：影子列在托管库里
 * 不存在（不进 `schema.ts`），且配置在非 `openai-compat` 下硬关。
 */
import { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { sql } from 'drizzle-orm';
import type { AnnShadowConfig } from '@server/modules/ai-providers/ann-shadow.config';
import { VECTOR_DISTANCE_MAX, VECTOR_LIMIT } from './recall.shared';

/**
 * 向量通道的「影子列 ANN + 原列精确重排」查询（v1.57.0）。
 *
 * 只用于自部署且维度 > 2000 的场景；托管与 ≤2000 维走 channel-vector.ts 的原列路径。
 *
 * 两段式的原因：
 * 1. `embedding_ann (halfvec 前 4000 维)` 只负责**缩小候选集**，HNSW 索引在它上面；
 * 2. 阈值与最终排序仍用全量 `embedding`（4096 维）计算，因此 0.6 硬闸与
 *    `1 - distance` 出口分数的语义与改造前完全一致，不需要重新标定阈值。
 *
 * 事务内用 SET LOCAL 设 pgvector 参数（会话级 SET 会在连接池里残留并污染其它查询）。
 */

export type AnnTable = 'world_facts' | 'experiences' | 'observations';

/** 表名与内容列白名单：raw SQL 只允许拼这两个常量，禁止外部输入 */
const TABLE_SPEC: Record<AnnTable, { table: string; content: string }> = {
  world_facts: { table: 'world_facts', content: 'content' },
  experiences: { table: 'experiences', content: 'content' },
  observations: { table: 'observations', content: 'statement' },
};

export interface AnnRawRow {
  id: string;
  content: string;
  distance: number;
}

/** pgvector ≥ 0.8 才有 hnsw.iterative_scan；探测失败按不支持处理（不影响主路径） */
let iterativeScanSupport: Promise<boolean> | undefined;

/** 影子索引存活探测（一次缓存）：缺索引时 ANN 路径仍能跑，但是全表扫 halfvec，比精确路径更差 */
let annIndexProbe: Promise<boolean> | undefined;

const logger = new Logger('VectorAnn');

export function resetAnnCapabilityCache(): void {
  iterativeScanSupport = undefined;
  annIndexProbe = undefined;
}

/**
 * 影子索引是否可用。返回 false 时调用方应退回精确路径（不能只 warn 后继续）。
 * 只在「表里有向量 + 无有效索引」时告警一次：空库启动属正常，不应刷屏。
 */
export async function annIndexReady(db: PostgresJsDatabase): Promise<boolean> {
  if (annIndexProbe === undefined) {
    annIndexProbe = (async (): Promise<boolean> => {
      const rows = (await db.execute(sql`
        SELECT count(*)::int AS total
          FROM pg_index i
          JOIN pg_class c ON c.oid = i.indexrelid
         WHERE c.relname LIKE 'idx\\_%\\_embedding\\_ann'
           AND i.indisvalid
      `)) as unknown as { total: number }[];
      if ((rows[0]?.total ?? 0) > 0) return true;
      const dataRows = (await db.execute(sql`
        SELECT 1 AS has_data FROM world_facts
         WHERE embedding IS NOT NULL LIMIT 1
      `)) as unknown as unknown[];
      if (Array.isArray(dataRows) && dataRows.length > 0) {
        logger.warn(
          'ANN shadow: 库里有向量但缺少有效 idx_*_embedding_ann，已退回精确扫描。' +
            '请执行 deploy/db/local/ann-index.sql 建索引后重启（开箱可用，但不会自动变快）',
        );
      }
      return false;
    })().catch(() => false);
  }
  return annIndexProbe;
}

export async function supportsIterativeScan(
  db: PostgresJsDatabase,
): Promise<boolean> {
  if (iterativeScanSupport === undefined) {
    iterativeScanSupport = db
      .execute(
        sql`SELECT 1 AS ok FROM pg_settings WHERE name = 'hnsw.iterative_scan' LIMIT 1`,
      )
      .then((rows: unknown) => Array.isArray(rows) && rows.length > 0)
      .catch(() => false);
  }
  return iterativeScanSupport;
}

function parseAnnRows(result: unknown): AnnRawRow[] {
  const rows: unknown[] = Array.isArray(result) ? result : [];
  const parsed: AnnRawRow[] = [];
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.content !== 'string') {
      continue;
    }
    const distance: number = Number(record.distance);
    if (!Number.isFinite(distance)) continue;
    parsed.push({ id: record.id, content: record.content, distance });
  }
  return parsed;
}

/**
 * 单表 ANN 检索：影子列取 K 条候选 → 原列精确距离 → 过 0.6 闸门 → 排序截断。
 * 返回的 distance 是**全量原列**的 cosine 距离，调用方按原口径计分。
 */
export async function annRows(
  db: PostgresJsDatabase,
  table: AnnTable,
  bankIds: string[],
  queryEmbedding: string,
  config: AnnShadowConfig,
): Promise<AnnRawRow[]> {
  if (bankIds.length === 0) return [];
  const spec = TABLE_SPEC[table];
  const bankFilter = sql`bank_id IN (${sql.join(
    bankIds.map((id: string) => sql`${id}`),
    sql`, `,
  )})`;
  const iterative: boolean = await supportsIterativeScan(db);

  const raw: unknown = await db.transaction(async (tx) => {
    // 数值参数必须内联：SET 是工具语句，不接受绑定参数；取值来自 readIntEnv 的整数
    await tx.execute(sql.raw(`SET LOCAL hnsw.ef_search = ${config.efSearch}`));
    if (iterative) {
      await tx.execute(
        sql.raw(`SET LOCAL hnsw.iterative_scan = relaxed_order`),
      );
      await tx.execute(
        sql.raw(`SET LOCAL hnsw.max_scan_tuples = ${config.maxScanTuples}`),
      );
    }
    return tx.execute(sql`
      SELECT id, content, distance FROM (
        SELECT id, content, embedding <=> ${queryEmbedding}::vector AS distance
          FROM (
            SELECT id, ${sql.raw(spec.content)} AS content, embedding
              FROM ${sql.raw(spec.table)}
             WHERE ${bankFilter}
               AND embedding_ann IS NOT NULL
             ORDER BY embedding_ann <=> fn_memory_ann_shadow(${queryEmbedding}::vector)
             LIMIT ${config.candidates}
          ) ann
         WHERE embedding <=> ${queryEmbedding}::vector < ${VECTOR_DISTANCE_MAX}
      ) reranked
      ORDER BY distance
      LIMIT ${VECTOR_LIMIT}
    `);
  });
  return parseAnnRows(raw);
}

/**
 * semantic 族构造器：抽样锚点实测 p90 阈值 + 逐行参数化 kNN 建边。
 * kNN 与 upsert 原语在 memory/link-edges.shared，与 retain 增量建边同口径。
 */
import type { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, count, eq, sql } from 'drizzle-orm';
import {
  experiences,
  observations,
  worldFacts,
} from '@server/database/schema';
import {
  nearestNeighbors,
  normalizeEdge,
  upsertMemoryLinks,
  type LinkEdgeInput,
  type SemanticNeighbor,
} from '../../memory/link-edges.shared';
import {
  ANCHOR_SAMPLE_MAX,
  MEMORY_TABLES,
  SEMANTIC_QUERY_CONCURRENCY,
  SEMANTIC_ROW_BATCH,
  THRESHOLD_FALLBACK,
  THRESHOLD_FLOOR,
  envThreshold,
  round2,
  round4,
  runBatched,
  type EmbeddingCountRow,
  type EmbeddingRow,
  type ThresholdStats,
} from './link-builder.shared';

/** 抽样锚点 → 每个锚点最近邻距离（剔除自身），供阈值实测与合并统计 */
export async function sampleNearestDistances(
  db: PostgresJsDatabase,
  logger: Logger,
  bankId: string,
): Promise<number[]> {
  const counts = await embeddingCounts(db, bankId);
  const total = counts.reduce(
    (sum: number, item: EmbeddingCountRow) => sum + item.total,
    0,
  );
  if (total === 0) return [];

  const distances: number[] = [];
  for (const item of counts) {
    if (item.total === 0) continue;
    const quota = Math.min(
      item.total,
      Math.max(1, Math.round((ANCHOR_SAMPLE_MAX * item.total) / total)),
    );
    const anchors = await sampleAnchors(db, bankId, item.sqlName, quota);
    await runBatched(
      anchors,
      SEMANTIC_QUERY_CONCURRENCY,
      async (anchor: EmbeddingRow) => {
        try {
          const neighbors = await nearestNeighbors(
            db,
            bankId,
            anchor.embedding,
          );
          const first = neighbors.find(
            (item2: SemanticNeighbor) => item2.id !== anchor.id,
          );
          if (first) distances.push(first.distance);
        } catch (error) {
          logger.warn(
            `链接层：阈值抽样 kNN 失败（库 ${bankId}，锚点 ${anchor.id}）：${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      },
    );
  }
  return distances;
}

async function embeddingCounts(
  db: PostgresJsDatabase,
  bankId: string,
): Promise<EmbeddingCountRow[]> {
  const [factRow, expRow, obsRow] = await Promise.all([
    db
      .select({ total: count() })
      .from(worldFacts)
      .where(
        and(eq(worldFacts.bankId, bankId), sql`embedding IS NOT NULL`),
      ),
    db
      .select({ total: count() })
      .from(experiences)
      .where(
        and(eq(experiences.bankId, bankId), sql`embedding IS NOT NULL`),
      ),
    db
      .select({ total: count() })
      .from(observations)
      .where(
        and(eq(observations.bankId, bankId), sql`embedding IS NOT NULL`),
      ),
  ]);
  return [
    { sqlName: 'world_facts', total: Number(factRow[0]?.total ?? 0) },
    { sqlName: 'experiences', total: Number(expRow[0]?.total ?? 0) },
    { sqlName: 'observations', total: Number(obsRow[0]?.total ?? 0) },
  ];
}

async function sampleAnchors(
  db: PostgresJsDatabase,
  bankId: string,
  sqlName: string,
  limit: number,
): Promise<EmbeddingRow[]> {
  const raw = await db.execute(sql`
    SELECT id, embedding::text AS embedding
    FROM ${sql.raw(sqlName)}
    WHERE bank_id = ${bankId}
      AND embedding IS NOT NULL
    ORDER BY random()
    LIMIT ${limit}
  `);
  return raw as unknown as EmbeddingRow[];
}

/** 全库有 embedding 的行按 id 游标分批 → 阈值内近邻生成语义边 */
export async function buildSemanticEdges(
  db: PostgresJsDatabase,
  logger: Logger,
  bankId: string,
  threshold: number,
  sinceIso: string | null,
  heartbeat?: () => Promise<void>,
): Promise<number> {
  let written = 0;
  for (const table of MEMORY_TABLES) {
    let cursor: string | null = null;
    for (;;) {
      const rows = await fetchEmbeddingBatch(
        db,
        bankId,
        table.sqlName,
        cursor,
        sinceIso,
      );
      if (rows.length === 0) break;

      const edges: LinkEdgeInput[] = [];
      await runBatched(
        rows,
        SEMANTIC_QUERY_CONCURRENCY,
        async (row: EmbeddingRow) => {
          try {
            const neighbors = await nearestNeighbors(
              db,
              bankId,
              row.embedding,
            );
            const picked = neighbors
              .filter((item: SemanticNeighbor) => item.id !== row.id)
              .slice(0, 2)
              .filter((item: SemanticNeighbor) => item.distance < threshold);
            for (const item of picked) {
              edges.push(
                normalizeEdge(
                  { id: row.id, network: table.network },
                  { id: item.id, network: item.network },
                  'semantic',
                  null,
                  round4(Math.max(0, 1 - item.distance)),
                  null,
                ),
              );
            }
          } catch (error) {
            logger.warn(
              `链接层：语义 kNN 失败（库 ${bankId}，记忆 ${row.id}）：${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        },
      );

      written += await upsertMemoryLinks(db, bankId, edges);
      cursor = rows[rows.length - 1].id;
      // 每批续期：本族实测单库可达 32 分钟，心跳证明进程存活避免被孤儿判定误杀
      if (heartbeat !== undefined) await heartbeat();
      if (rows.length < SEMANTIC_ROW_BATCH) break;
    }
  }
  return written;
}

async function fetchEmbeddingBatch(
  db: PostgresJsDatabase,
  bankId: string,
  sqlName: string,
  cursor: string | null,
  sinceIso: string | null,
): Promise<EmbeddingRow[]> {
  const raw = await db.execute(sql`
    SELECT id, embedding::text AS embedding
    FROM ${sql.raw(sqlName)}
    WHERE bank_id = ${bankId}
      AND embedding IS NOT NULL
      ${sinceIso === null ? sql`` : sql`AND _updated_at >= ${sinceIso}::timestamptz`}
      ${cursor === null ? sql`` : sql`AND id > ${cursor}::uuid`}
    ORDER BY id
    LIMIT ${SEMANTIC_ROW_BATCH}
  `);
  return raw as unknown as EmbeddingRow[];
}

/** 阈值统计：中位数 / P90（nearest-rank）；环境变量优先，否则 P90（下限 0.05） */
export function statsOf(distances: number[]): ThresholdStats {
  const env: number | null = envThreshold();
  if (distances.length === 0) {
    return {
      sampleSize: 0,
      median: 0,
      p90: 0,
      chosen: env ?? THRESHOLD_FALLBACK,
    };
  }
  const sorted = [...distances].sort((a: number, b: number) => a - b);
  const n = sorted.length;
  const median: number =
    n % 2 === 1
      ? sorted[(n - 1) / 2]
      : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const p90Index = Math.min(n - 1, Math.max(0, Math.ceil(n * 0.9) - 1));
  const p90: number = sorted[p90Index];
  const chosen: number = env ?? Math.max(THRESHOLD_FLOOR, round2(p90));
  return {
    sampleSize: n,
    median: round4(median),
    p90: round4(p90),
    chosen: round4(chosen),
  };
}

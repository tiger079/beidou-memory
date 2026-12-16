/**
 * 向量通道（原列精确路径 + 自部署影子列分支）。
 *
 * 形态归属：**shared**。本文件不做任何「托管 / 自部署」判断：分派全部收在
 * `vector-query-strategy.ts`（v1.57.4），这里只按 plan 执行。
 * **托管分支永不激活**：`EMBED_ANN_SHADOW` 缺省 off 且非 openai-compat 硬关，
 * 托管线上只会拿到 `kind: 'exact'`。
 */
import { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, inArray, sql } from 'drizzle-orm';
import type {
  ChannelHit,
  ChannelResult,
  MemoryNetworkType,
} from '@shared/api.interface';
import { experiences, observations, worldFacts } from '@server/database/schema';
import { CHANNEL_LIMIT, VECTOR_DISTANCE_MAX, VECTOR_LIMIT } from './recall.shared';
import { annRows } from './channel-vector-ann';
import {
  selectVectorQuery,
  type VectorQueryPlan,
} from './vector-query-strategy';

/** 影子列路径需要的配置（类型由策略文件给出，本文件不直接依赖 ann-shadow.config） */
type AnnPlanConfig = Extract<VectorQueryPlan, { kind: 'ann-shadow' }>['config'];

interface RawRow {
  id: string;
  content: string;
  distance: number;
}

interface NetworkRows {
  facts: RawRow[];
  experiences: RawRow[];
  observations: RawRow[];
}

/** 原列精确路径（托管形态与 ≤2000 维的自部署形态走这里，行为与改造前一致） */
async function exactRows(
  db: PostgresJsDatabase,
  bankIds: string[],
  queryEmbedding: string,
): Promise<NetworkRows> {
  const factRows: RawRow[] = await db
    .select({
      id: worldFacts.id,
      content: worldFacts.content,
      distance: sql<number>`embedding <=> ${queryEmbedding}::vector`,
    })
    .from(worldFacts)
    .where(
      and(
        sql`embedding IS NOT NULL`,
        inArray(worldFacts.bankId, bankIds),
        sql`embedding <=> ${queryEmbedding}::vector < ${VECTOR_DISTANCE_MAX}`,
      ),
    )
    .orderBy(sql`embedding <=> ${queryEmbedding}::vector`)
    .limit(VECTOR_LIMIT);
  const expRows: RawRow[] = await db
    .select({
      id: experiences.id,
      content: experiences.content,
      distance: sql<number>`embedding <=> ${queryEmbedding}::vector`,
    })
    .from(experiences)
    .where(
      and(
        sql`embedding IS NOT NULL`,
        inArray(experiences.bankId, bankIds),
        sql`embedding <=> ${queryEmbedding}::vector < ${VECTOR_DISTANCE_MAX}`,
      ),
    )
    .orderBy(sql`embedding <=> ${queryEmbedding}::vector`)
    .limit(VECTOR_LIMIT);
  const obsRows: RawRow[] = await db
    .select({
      id: observations.id,
      content: observations.statement,
      distance: sql<number>`embedding <=> ${queryEmbedding}::vector`,
    })
    .from(observations)
    .where(
      and(
        sql`embedding IS NOT NULL`,
        inArray(observations.bankId, bankIds),
        sql`embedding <=> ${queryEmbedding}::vector < ${VECTOR_DISTANCE_MAX}`,
      ),
    )
    .orderBy(sql`embedding <=> ${queryEmbedding}::vector`)
    .limit(VECTOR_LIMIT);
  return { facts: factRows, experiences: expRows, observations: obsRows };
}

/** 影子列 ANN 路径：三表并行，候选集由 halfvec HNSW 缩小，距离仍取全量原列 */
async function annNetworkRows(
  db: PostgresJsDatabase,
  bankIds: string[],
  queryEmbedding: string,
  config: AnnPlanConfig,
): Promise<NetworkRows> {
  const [facts, exps, obss] = await Promise.all([
    annRows(db, 'world_facts', bankIds, queryEmbedding, config),
    annRows(db, 'experiences', bankIds, queryEmbedding, config),
    annRows(db, 'observations', bankIds, queryEmbedding, config),
  ]);
  return { facts, experiences: exps, observations: obss };
}

export async function vectorHits(
  db: PostgresJsDatabase,
  bankIds: string[],
  queryEmbedding: string,
): Promise<ChannelHit[]> {
  const plan: VectorQueryPlan = await selectVectorQuery(db);
  const rows: NetworkRows =
    plan.kind === 'ann-shadow'
      ? await annNetworkRows(db, bankIds, queryEmbedding, plan.config)
      : await exactRows(db, bankIds, queryEmbedding);

  const merged: {
    id: string;
    network: MemoryNetworkType;
    content: string;
    distance: number;
  }[] = [
    ...rows.facts.map((r: RawRow) => ({
      ...r,
      network: 'world_fact' as const,
    })),
    ...rows.experiences.map((r: RawRow) => ({
      ...r,
      network: 'experience' as const,
    })),
    ...rows.observations.map((r: RawRow) => ({
      ...r,
      network: 'observation' as const,
    })),
  ];
  merged.sort(
    (a: { distance: number }, b: { distance: number }) =>
      a.distance - b.distance,
  );
  return merged.slice(0, CHANNEL_LIMIT).map((row) => ({
    id: row.id,
    network: row.network,
    content: row.content,
    score: Math.max(0.01, 1 - row.distance),
  }));
}

/** 第四路向量：cosine 距离升序取全局 topN，出口分数 1 - distance */
export async function vectorChannel(
  db: PostgresJsDatabase,
  logger: Logger,
  bankIds: string[],
  embeddingPromise: Promise<string | null>,
): Promise<ChannelResult> {
  try {
    const queryEmbedding = await embeddingPromise;
    if (queryEmbedding === null) return { channel: 'vector', hits: [] };
    const hits = await vectorHits(db, bankIds, queryEmbedding);
    return { channel: 'vector', hits };
  } catch (error) {
    logger.error(
      '向量检索通道失败，已跳过',
      error instanceof Error ? error.stack : String(error),
    );
    return { channel: 'vector', hits: [] };
  }
}

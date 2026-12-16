import { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  and,
  desc,
  eq,
  inArray,
  or,
  sql,
  type Column,
  type SQL,
} from 'drizzle-orm';
import type {
  ChannelHit,
  ChannelResult,
  MemoryNetworkType,
} from '@shared/api.interface';
import {
  entities as entitiesTable,
  experiences,
  observations,
  relations as relationsTable,
  worldFacts,
} from '@server/database/schema';
import { coerceStringArray } from '../ai.service';
import { readIntEnv } from '@server/common/utils/env';
import {
  CHANNEL_FETCH_LIMIT,
  CHANNEL_LIMIT,
  VECTOR_DISTANCE_MAX,
} from './recall.shared';

/** 实体通道种子集上限：防长 query 命中海量实体后 ??| 数组过大 */
const ENTITY_MATCHED_MAX = 64;
/** 语义种子：取向量 topN（距离阈值内）记忆的实体并入种子集 */
const ENTITY_SEMANTIC_SEED_LIMIT = 10;
/** 实体通道整路超时（ms）：超时降级返回空命中，不拖慢五路并行 */
const ENTITY_CHANNEL_TIMEOUT_MS: number = readIntEnv(
  'RECALL_ENTITY_TIMEOUT_MS',
  2000,
);

/** 实体通道原始命中（cnt = SQL 命中实体数，出口再映射 tanh） */
interface EntityRawHit {
  id: string;
  network: MemoryNetworkType;
  content: string;
  cnt: number;
}

/** 命中实体数：行内实体数组与查询命中集的交集大小（DISTINCT 对齐官方计数） */
function entityHitCountExpr(column: Column, nameArray: SQL): SQL<number> {
  return sql<number>`(SELECT count(DISTINCT e)
    FROM jsonb_array_elements_text(${column}) AS e
    WHERE e = ANY(${nameArray}))`;
}

/** 语义种子记忆 id：三网络向量距离升序取全局 topN（阈值内） */
async function semanticSeedIds(
  db: PostgresJsDatabase,
  bankIds: string[],
  queryEmbedding: string,
): Promise<string[]> {
  const nearest = (
    table: typeof worldFacts | typeof experiences | typeof observations,
  ) =>
    db
      .select({
        id: table.id,
        distance: sql<number>`embedding <=> ${queryEmbedding}::vector`,
      })
      .from(table)
      .where(
        and(
          sql`embedding IS NOT NULL`,
          inArray(table.bankId, bankIds),
          sql`embedding <=> ${queryEmbedding}::vector < ${VECTOR_DISTANCE_MAX}`,
        ),
      )
      .orderBy(sql`embedding <=> ${queryEmbedding}::vector`)
      .limit(ENTITY_SEMANTIC_SEED_LIMIT);
  const [factRows, expRows, obsRows] = await Promise.all([
    nearest(worldFacts),
    nearest(experiences),
    nearest(observations),
  ]);
  return [...factRows, ...expRows, ...obsRows]
    .sort(
      (a: { distance: number }, b: { distance: number }) =>
        a.distance - b.distance,
    )
    .slice(0, ENTITY_SEMANTIC_SEED_LIMIT)
    .map((r: { id: string }) => r.id);
}

/** 语义种子记忆的 entities 批量取回（三网络一次 inArray，无 N+1） */
async function semanticSeedEntities(
  db: PostgresJsDatabase,
  bankIds: string[],
  ids: string[],
): Promise<{ entities: unknown }[]> {
  const [factRows, expRows, obsRows] = await Promise.all([
    db
      .select({ entities: worldFacts.entities })
      .from(worldFacts)
      .where(
        and(
          inArray(worldFacts.bankId, bankIds),
          inArray(worldFacts.id, ids),
        ),
      ),
    db
      .select({ entities: experiences.entities })
      .from(experiences)
      .where(
        and(
          inArray(experiences.bankId, bankIds),
          inArray(experiences.id, ids),
        ),
      ),
    db
      .select({ entities: observations.entities })
      .from(observations)
      .where(
        and(
          inArray(observations.bankId, bankIds),
          inArray(observations.id, ids),
        ),
      ),
  ]);
  return [...factRows, ...expRows, ...obsRows];
}

export async function entityChannel(
  db: PostgresJsDatabase,
  logger: Logger,
  bankId: string,
  bankIds: string[],
  query: string,
  embeddingPromise: Promise<string | null>,
): Promise<ChannelResult> {
  const entityRows = await db
    .select({ name: entitiesTable.name, aliases: entitiesTable.aliases })
    .from(entitiesTable)
    .where(eq(entitiesTable.bankId, bankId));

  const matched = new Set<string>();
  for (const entity of entityRows) {
    const names = [entity.name, ...coerceStringArray(entity.aliases)];
    const isMatched = names.some(
      (name: string) => name.length >= 2 && query.includes(name),
    );
    if (isMatched) matched.add(entity.name);
  }

  // 语义种子：向量近邻记忆的实体并入种子集，覆盖字面未命中的语义相关 query；
  // embedding 缺失或失败时静默跳过，不影响子串种子
  const queryEmbedding = await embeddingPromise;
  if (queryEmbedding !== null) {
    const semanticIds = await semanticSeedIds(db, bankIds, queryEmbedding);
    if (semanticIds.length > 0) {
      const knownNames = new Set(
        entityRows.map((e: { name: string }) => e.name),
      );
      const seedRows = await semanticSeedEntities(db, bankIds, semanticIds);
      for (const row of seedRows) {
        for (const name of coerceStringArray(row.entities)) {
          if (knownNames.has(name)) matched.add(name);
        }
      }
    }
  }

  // 一跳扩展：以初始命中集快照为种子，遍历中新增的端点不再参与本轮扩展，
  // 保证结果与数据库返回行序无关；关系边按种子名下推过滤，不预载全量
  const seedSnapshot = new Set<string>(matched);
  if (seedSnapshot.size > 0) {
    const seedNames: string[] = [...seedSnapshot];
    const relationRows: { src: string; dst: string }[] = await db
      .select({ src: relationsTable.src, dst: relationsTable.dst })
      .from(relationsTable)
      .where(
        and(
          eq(relationsTable.bankId, bankId),
          or(
            inArray(relationsTable.src, seedNames),
            inArray(relationsTable.dst, seedNames),
          ),
        ),
      );
    for (const rel of relationRows) {
      if (seedSnapshot.has(rel.src)) matched.add(rel.dst);
      else if (seedSnapshot.has(rel.dst)) matched.add(rel.src);
    }
  }
  if (matched.size === 0) {
    return { channel: 'entity', hits: [] };
  }
  if (matched.size > ENTITY_MATCHED_MAX) {
    logger.warn(
      `实体种子集 ${matched.size} 超上限，截断至 ${ENTITY_MATCHED_MAX}`,
    );
    const capped = [...matched].slice(0, ENTITY_MATCHED_MAX);
    matched.clear();
    for (const name of capped) matched.add(name);
  }

  const nameArray = sql`ARRAY[${sql.join(
    [...matched].map((n: string) => sql`${n}`),
    sql`, `,
  )}]::text[]`;

  const factCount = entityHitCountExpr(worldFacts.entities, nameArray);
  const expCount = entityHitCountExpr(experiences.entities, nameArray);
  const obsCount = entityHitCountExpr(observations.entities, nameArray);

  const factRows = await db
    .select({
      id: worldFacts.id,
      content: worldFacts.content,
      hitCount: factCount,
    })
    .from(worldFacts)
    .where(
      and(inArray(worldFacts.bankId, bankIds), sql`entities ??| ${nameArray}`),
    )
    .orderBy(desc(factCount), desc(worldFacts.createdAt))
    .limit(CHANNEL_FETCH_LIMIT);
  const expRows = await db
    .select({
      id: experiences.id,
      content: experiences.content,
      hitCount: expCount,
    })
    .from(experiences)
    .where(
      and(
        inArray(experiences.bankId, bankIds),
        sql`entities ??| ${nameArray}`,
      ),
    )
    .orderBy(desc(expCount), desc(experiences.createdAt))
    .limit(CHANNEL_FETCH_LIMIT);
  const obsRows = await db
    .select({
      id: observations.id,
      content: observations.statement,
      hitCount: obsCount,
    })
    .from(observations)
    .where(
      and(
        inArray(observations.bankId, bankIds),
        sql`entities ??| ${nameArray}`,
      ),
    )
    .orderBy(desc(obsCount), desc(observations.createdAt))
    .limit(CHANNEL_FETCH_LIMIT);

  const raw: EntityRawHit[] = [];
  const pushHits = (
    rows: { id: string; content: string; hitCount: number }[],
    network: MemoryNetworkType,
  ): void => {
    for (const row of rows) {
      const cnt: number = Number(row.hitCount);
      if (cnt > 0) {
        raw.push({ id: row.id, network, content: row.content, cnt });
      }
    }
  };
  pushHits(factRows, 'world_fact');
  pushHits(expRows, 'experience');
  pushHits(obsRows, 'observation');

  // 按原始命中数排序（tanh 单调，序等价；避免高计数饱和到 1.0 产生并列）
  raw.sort((a: EntityRawHit, b: EntityRawHit) => b.cnt - a.cnt);
  const hits: ChannelHit[] = raw
    .slice(0, CHANNEL_LIMIT)
    .map((r: EntityRawHit): ChannelHit => ({
      id: r.id,
      network: r.network,
      content: r.content,
      score: Math.tanh(r.cnt * 0.5),
    }));
  return { channel: 'entity', hits };
}

/** 实体通道超时保护：超时/失败降级返回空命中，trace 标记 entityDegraded */
export async function entityChannelWithTimeout(
  db: PostgresJsDatabase,
  logger: Logger,
  bankId: string,
  bankIds: string[],
  query: string,
  embeddingPromise: Promise<string | null>,
): Promise<{ result: ChannelResult; degraded: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      entityChannel(db, logger, bankId, bankIds, query, embeddingPromise),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('entity channel timeout')),
          ENTITY_CHANNEL_TIMEOUT_MS,
        );
      }),
    ]);
    return { result, degraded: false };
  } catch (error) {
    logger.warn(
      `实体通道降级（超时或失败，返回空命中）: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return { result: { channel: 'entity', hits: [] }, degraded: true };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

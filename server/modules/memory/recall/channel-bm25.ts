import { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { sql } from 'drizzle-orm';
import type { ChannelHit, ChannelResult, MemoryNetworkType } from '@shared/api.interface';
import { bm25QueryOf } from '../bm25-tokenize';
import { CHANNEL_LIMIT } from './recall.shared';

/** bm25 通道 db.execute 返回行（observations 的 statement 已别名为 content） */
interface Bm25RawRow {
  id: string;
  content: string;
  rank: number;
}

function parseBm25Rows(
  result: unknown,
  network: MemoryNetworkType,
): ChannelHit[] {
  const rows: unknown[] = Array.isArray(result) ? result : [];
  const hits: ChannelHit[] = [];
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue;
    const r = row as { [K in keyof Bm25RawRow]?: unknown };
    if (
      typeof r.id !== 'string' ||
      typeof r.content !== 'string' ||
      typeof r.rank !== 'number'
    ) {
      continue;
    }
    hits.push({
      id: r.id,
      network,
      content: r.content,
      score: r.rank,
    });
  }
  return hits;
}

export async function bm25Hits(
  db: PostgresJsDatabase,
  bankIds: string[],
  query: string,
): Promise<ChannelHit[]> {
  const cleaned = query.replace(/[^\p{L}\p{N}]/gu, '');
  if (cleaned.length < 2) return [];

  const bankFilter = sql`bank_id IN (${sql.join(
    bankIds.map((id: string) => sql`${id}`),
    sql`, `,
  )})`;
  const tsQueryString = bm25QueryOf(query);
  if (tsQueryString.length === 0) return [];
  const tsQuery = sql`to_tsquery('simple'::regconfig, ${tsQueryString})`;

  const factResult = await db.execute(sql`
    SELECT id, content,
      ts_rank(to_tsvector('simple'::regconfig, bm25_terms), ${tsQuery}) AS rank
    FROM world_facts
    WHERE ${bankFilter}
      AND to_tsvector('simple'::regconfig, bm25_terms) @@ ${tsQuery}
    ORDER BY rank DESC
    LIMIT ${CHANNEL_LIMIT}
  `);
  const expResult = await db.execute(sql`
    SELECT id, content,
      ts_rank(to_tsvector('simple'::regconfig, bm25_terms), ${tsQuery}) AS rank
    FROM experiences
    WHERE ${bankFilter}
      AND to_tsvector('simple'::regconfig, bm25_terms) @@ ${tsQuery}
    ORDER BY rank DESC
    LIMIT ${CHANNEL_LIMIT}
  `);
  const obsResult = await db.execute(sql`
    SELECT id, statement AS content,
      ts_rank(to_tsvector('simple'::regconfig, bm25_terms), ${tsQuery}) AS rank
    FROM observations
    WHERE ${bankFilter}
      AND to_tsvector('simple'::regconfig, bm25_terms) @@ ${tsQuery}
    ORDER BY rank DESC
    LIMIT ${CHANNEL_LIMIT}
  `);

  const merged: ChannelHit[] = [
    ...parseBm25Rows(factResult, 'world_fact'),
    ...parseBm25Rows(expResult, 'experience'),
    ...parseBm25Rows(obsResult, 'observation'),
  ];
  merged.sort((a: ChannelHit, b: ChannelHit) => b.score - a.score);
  return merged.slice(0, CHANNEL_LIMIT);
}

/** 第五路 bm25：中文感知分词全文检索（GIN 索引命中，表达式须与索引完全一致） */
export async function bm25Channel(
  db: PostgresJsDatabase,
  logger: Logger,
  bankIds: string[],
  query: string,
): Promise<ChannelResult> {
  try {
    const hits = await bm25Hits(db, bankIds, query);
    return { channel: 'bm25', hits };
  } catch (error) {
    logger.error(
      'BM25 检索通道失败，已跳过',
      error instanceof Error ? error.stack : String(error),
    );
    return { channel: 'bm25', hits: [] };
  }
}

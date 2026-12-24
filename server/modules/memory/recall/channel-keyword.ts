import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  and,
  desc,
  inArray,
  sql,
  type Column,
  type SQL,
} from 'drizzle-orm';
import type { ChannelHit, ChannelResult } from '@shared/api.interface';
import {
  experiences,
  observations,
  worldFacts,
} from '@server/database/schema';
import { CHANNEL_FETCH_LIMIT, CHANNEL_LIMIT } from './recall.shared';
import { containsPattern } from '@server/common/utils/like-pattern';

/** 关键词路 token 上限：取最长（区分度最高）的前 N 个 */
const KEYWORD_TOKEN_MAX = 12;

function tokenizeQuery(query: string): string[] {
  const tokens = new Set<string>();
  const words = query.match(/[A-Za-z0-9]+/g) ?? [];
  for (const word of words) {
    if (word.length >= 2) tokens.add(word);
  }
  const chineseRuns = query.match(/[\u4e00-\u9fff]+/gu) ?? [];
  for (const run of chineseRuns) {
    for (let i = 0; i + 2 <= run.length; i += 1) {
      tokens.add(run.slice(i, i + 2));
    }
  }
  return [...tokens];
}

function keywordScoreExpr(column: Column, tokens: string[]): SQL<number> {
  return sql<number>`(${sql.join(
    tokens.map(
      (t: string) =>
        sql`(CASE WHEN ${column} ILIKE ${containsPattern(t.toLowerCase())} THEN 1 ELSE 0 END)`,
    ),
    sql` + `,
  )})`;
}

/** 关键词路：token 子串命中计分，SQL 内完成、不再内存预载 */
export async function keywordChannel(
  db: PostgresJsDatabase,
  bankIds: string[],
  query: string,
): Promise<ChannelResult> {
  const tokens: string[] = tokenizeQuery(query)
    .sort((a: string, b: string) => b.length - a.length)
    .slice(0, KEYWORD_TOKEN_MAX);
  if (tokens.length === 0) {
    return { channel: 'keyword', hits: [] };
  }

  const factScore = keywordScoreExpr(worldFacts.content, tokens);
  const expScore = keywordScoreExpr(experiences.content, tokens);
  const obsScore = keywordScoreExpr(observations.statement, tokens);

  const [factRows, expRows, obsRows] = await Promise.all([
    db
      .select({
        id: worldFacts.id,
        content: worldFacts.content,
        score: factScore,
      })
      .from(worldFacts)
      .where(and(inArray(worldFacts.bankId, bankIds), sql`${factScore} > 0`))
      .orderBy(desc(factScore))
      .limit(CHANNEL_FETCH_LIMIT),
    db
      .select({
        id: experiences.id,
        content: experiences.content,
        score: expScore,
      })
      .from(experiences)
      .where(and(inArray(experiences.bankId, bankIds), sql`${expScore} > 0`))
      .orderBy(desc(expScore))
      .limit(CHANNEL_FETCH_LIMIT),
    db
      .select({
        id: observations.id,
        content: observations.statement,
        score: obsScore,
      })
      .from(observations)
      .where(and(inArray(observations.bankId, bankIds), sql`${obsScore} > 0`))
      .orderBy(desc(obsScore))
      .limit(CHANNEL_FETCH_LIMIT),
  ]);

  const hits: ChannelHit[] = [
    ...factRows.map(
      (r: { id: string; content: string; score: number }): ChannelHit => ({
        id: r.id,
        network: 'world_fact',
        content: r.content,
        score: r.score,
      }),
    ),
    ...expRows.map(
      (r: { id: string; content: string; score: number }): ChannelHit => ({
        id: r.id,
        network: 'experience',
        content: r.content,
        score: r.score,
      }),
    ),
    ...obsRows.map(
      (r: { id: string; content: string; score: number }): ChannelHit => ({
        id: r.id,
        network: 'observation',
        content: r.content,
        score: r.score,
      }),
    ),
  ];
  hits.sort((a: ChannelHit, b: ChannelHit) => b.score - a.score);
  return { channel: 'keyword', hits: hits.slice(0, CHANNEL_LIMIT) };
}

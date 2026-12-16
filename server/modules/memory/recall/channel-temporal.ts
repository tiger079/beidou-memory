import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, asc, gte, inArray, lt, or } from 'drizzle-orm';
import type { ChannelHit, ChannelResult } from '@shared/api.interface';
import {
  experiences,
  worldFacts,
} from '@server/database/schema';
import { parseTimeRange } from '../time-parse';
import { CHANNEL_FETCH_LIMIT, CHANNEL_LIMIT } from './recall.shared';

/** 时间路：窗口内按距中点远近给连续分；v1.47.0 跨期事件按区间与查询窗重叠判定，
 * 区间命中用重叠段中点计分（官方 best_date 语义），单点事件行为不变 */
export async function timeChannel(
  db: PostgresJsDatabase,
  bankIds: string[],
  query: string,
): Promise<ChannelResult> {
  const range = parseTimeRange(query);
  if (range === null) {
    return { channel: 'time', hits: [] };
  }
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();
  const midpointMs = fromMs + (toMs - fromMs) / 2;
  const halfWindowMs = Math.max((toMs - fromMs) / 2, 3600000);

  const factRows = await db
    .select({
      id: worldFacts.id,
      content: worldFacts.content,
      occurredAt: worldFacts.occurredAt,
      occurredEnd: worldFacts.occurredEnd,
    })
    .from(worldFacts)
    .where(
      and(
        inArray(worldFacts.bankId, bankIds),
        or(
          and(
            gte(worldFacts.occurredAt, range.from),
            lt(worldFacts.occurredAt, range.to),
          ),
          and(
            lt(worldFacts.occurredAt, range.to),
            gte(worldFacts.occurredEnd, range.from),
          ),
        ),
      ),
    )
    .orderBy(asc(worldFacts.occurredAt))
    .limit(CHANNEL_FETCH_LIMIT);
  const expRows = await db
    .select({
      id: experiences.id,
      content: experiences.content,
      occurredAt: experiences.occurredAt,
      occurredEnd: experiences.occurredEnd,
    })
    .from(experiences)
    .where(
      and(
        inArray(experiences.bankId, bankIds),
        or(
          and(
            gte(experiences.occurredAt, range.from),
            lt(experiences.occurredAt, range.to),
          ),
          and(
            lt(experiences.occurredAt, range.to),
            gte(experiences.occurredEnd, range.from),
          ),
        ),
      ),
    )
    .orderBy(asc(experiences.occurredAt))
    .limit(CHANNEL_FETCH_LIMIT);

  const proximityScore = (t: Date): number =>
    Math.max(0.05, 1 - Math.abs(t.getTime() - midpointMs) / halfWindowMs);

  /** 区间与查询窗重叠段的中点；单点事件直接用自身时间 */
  const effectiveTime = (
    start: Date | null,
    end: Date | null,
  ): Date | null => {
    if (start === null) return null;
    if (end === null || end.getTime() <= start.getTime()) return start;
    const lo = Math.max(start.getTime(), fromMs);
    const hi = Math.min(end.getTime(), toMs);
    if (hi < lo) return start;
    return new Date(lo + (hi - lo) / 2);
  };

  type TimeRow = {
    id: string;
    content: string;
    occurredAt: Date | null;
    occurredEnd: Date | null;
  };
  const hits: ChannelHit[] = [
    ...factRows.map((r: TimeRow) => {
      const t = effectiveTime(r.occurredAt, r.occurredEnd);
      return {
        id: r.id,
        network: 'world_fact' as const,
        content: r.content,
        score: t ? proximityScore(t) : 0.5,
      };
    }),
    ...expRows.map((r: TimeRow) => {
      const t = effectiveTime(r.occurredAt, r.occurredEnd);
      return {
        id: r.id,
        network: 'experience' as const,
        content: r.content,
        score: t ? proximityScore(t) : 0.5,
      };
    }),
  ];
  hits.sort((a: ChannelHit, b: ChannelHit) => b.score - a.score);
  return { channel: 'time', hits: hits.slice(0, CHANNEL_LIMIT) };
}

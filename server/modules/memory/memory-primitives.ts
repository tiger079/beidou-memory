/**
 * 共享原语：跨服务重复出现的纯函数与计数查询单点。
 * 只收「逐字同语义」的实现——有差异的保持调用方原样，不在这里做统一化。
 */
import { createHash } from 'node:crypto';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, count, eq, gt } from 'drizzle-orm';
import {
  experiences,
  observations,
  worldFacts,
} from '@server/database/schema';

/** 业务时区相对 UTC 的偏移（Asia/Shanghai 无夏令时，恒 +8h） */
const SHANGHAI_TZ_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 文本 sha256（十六进制小写）——信念账本前后 hash 口径 */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** 归一化到 [0, 1] */
export function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/**
 * 本自然周起点（周一 00:00，业务时区 Asia/Shanghai）对应的 UTC 时刻。
 * 实现沿用各调用方既有口径：把 now 平移到上海时间后取 UTC 星期几，
 * 回退到当周周一 00:00 再平移回 UTC。
 */
export function shanghaiWeekStart(now?: Date): Date {
  const base: number = now === undefined ? Date.now() : now.getTime();
  const shNow = new Date(base + SHANGHAI_TZ_OFFSET_MS);
  const dayIdx = (shNow.getUTCDay() + 6) % 7;
  return new Date(
    Date.UTC(
      shNow.getUTCFullYear(),
      shNow.getUTCMonth(),
      shNow.getUTCDate() - dayIdx,
    ) - SHANGHAI_TZ_OFFSET_MS,
  );
}

/**
 * 三网络（world_facts / experiences / observations）记忆行计数。
 * since 省略 = 全量计数；传入时只计 created_at 严格大于 since 的行（增量水位口径）。
 */
export async function countNetworkRows(
  db: PostgresJsDatabase,
  bankId: string,
  since?: Date,
): Promise<number> {
  const factWhere =
    since === undefined
      ? eq(worldFacts.bankId, bankId)
      : and(eq(worldFacts.bankId, bankId), gt(worldFacts.createdAt, since));
  const expWhere =
    since === undefined
      ? eq(experiences.bankId, bankId)
      : and(
          eq(experiences.bankId, bankId),
          gt(experiences.createdAt, since),
        );
  const obsWhere =
    since === undefined
      ? eq(observations.bankId, bankId)
      : and(
          eq(observations.bankId, bankId),
          gt(observations.createdAt, since),
        );
  const [factRows, expRows, obsRows] = await Promise.all([
    db.select({ total: count() }).from(worldFacts).where(factWhere),
    db.select({ total: count() }).from(experiences).where(expWhere),
    db.select({ total: count() }).from(observations).where(obsWhere),
  ]);
  return (
    Number(factRows[0]?.total ?? 0) +
    Number(expRows[0]?.total ?? 0) +
    Number(obsRows[0]?.total ?? 0)
  );
}

/**
 * LLM 输入的日期标注前缀（巩固分诊 / 反思修订 / 离线去重三处逐字一致）：
 * 发生于与陈述于同日只留一个，缺一项就少一段，全缺返回空串。
 */
export function formatMemoryDateLabel(
  occurred: string | null,
  stated: string | null,
): string {
  if (occurred && stated && occurred !== stated) {
    return `[发生于 ${occurred}；陈述于 ${stated}] `;
  }
  if (occurred) return `[发生于 ${occurred}] `;
  if (stated) return `[陈述于 ${stated}] `;
  return '';
}

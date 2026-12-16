import type { PostgresJsDatabase } from '@server/database/database.provider';
import { eq, sql } from 'drizzle-orm';
import type { ContentRefFulltext } from '@shared/api.interface';
import { contentRefs } from '@server/database/schema';
import { readIntEnv } from '@server/common/utils/env';
import { scanSensitive } from './sensitive-scan';

/**
 * M5 content_refs（外挂原文）单点：取回、脱敏、生命周期回收。
 *
 * 三条不变量（改动前先读）：
 * 1. **落库前必过脱敏**：`prepareContentRefText` 是写入唯一入口，与受理阶段
 *    `scanSensitive` 同一套规则二次兜底——即便将来有调用方绕过受理直接写外挂，
 *    也不会把明文凭据落进 fulltext。
 * 2. **取回即刷新引用时间**：`last_referenced_at` 只在这里更新，GC 凭它判「还有人要」。
 * 3. **只删孤儿**：仍有存活记忆行（world_facts / experiences）或撤回存档（preimage.refId）
 *    指向它时一律不删——删了就是取回 404 + 观察链悬空。
 */

/** 外挂原文保留天数：自「最近一次被取回」起算（无取回记录时按创建时间），缺省 180 天。 */
export const CONTENT_REFS_TTL_DAYS_DEFAULT = 180;

export function contentRefsTtlDays(): number {
  return readIntEnv('CONTENT_REFS_TTL_DAYS', CONTENT_REFS_TTL_DAYS_DEFAULT);
}

/**
 * 写入前脱敏（唯一入口）：返回脱敏文本与命中次数。
 *
 * 命中次数要回写审计 detail：运维据此判断「这个库里确实出现过凭据明文」，
 * 而不是只能靠事后全表扫描。
 */
export function prepareContentRefText(text: string): {
  text: string;
  redactedHits: number;
} {
  const scan = scanSensitive(text);
  return { text: scan.text, redactedHits: scan.hitCount };
}

/** GC 截止时刻：早于此刻（含无取回记录时按创建时间）才可能被回收。 */
export function contentRefsGcCutoff(ttlDays: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - ttlDays * 24 * 60 * 60 * 1000);
}

/**
 * M5 原文取回原语（控制台与 openapi 共用）。
 *
 * 归属校验语义：行不存在与跨库（bankId 不匹配）一律返回 null，
 * 由调用方统一转 404 —— 两侧对外语义保持一致。
 *
 * 成功取回后刷新 `last_referenced_at`：失败只降级为「这条可能被 GC 提前回收」，
 * 绝不能因为刷新时钟失败而让取回本身报错。
 */
export async function loadContentRefFulltext(
  db: PostgresJsDatabase,
  bankId: string,
  refId: string,
): Promise<ContentRefFulltext | null> {
  const rows = await db
    .select()
    .from(contentRefs)
    .where(eq(contentRefs.id, refId))
    .limit(1);
  const row = rows[0];
  if (!row || row.bankId !== bankId) return null;
  try {
    await db
      .update(contentRefs)
      .set({ lastReferencedAt: new Date() })
      .where(eq(contentRefs.id, refId));
  } catch {
    // 引用时间刷新失败不影响取回；只影响这条的 GC 宽限期
  }
  return {
    id: row.id,
    bankId: row.bankId,
    refType: row.refType,
    source: row.source,
    charCount: row.charCount,
    tokenEstimate: row.tokenEstimate,
    createdAt: row.createdAt.toISOString(),
    fulltext: row.fulltext,
  };
}

export interface ContentRefGcResult {
  /** 本轮删除条数 */
  deleted: number;
  /** 本轮生效的 TTL 天数 */
  ttlDays: number;
}

/**
 * 回收无引用且过期的外挂原文（单批最多 `limit` 条，缺省 500）。
 *
 * 三道 NOT EXISTS 都是必需的：
 * - world_facts / experiences 的 `ref_id` 是外键，且没有 ON DELETE CASCADE ——
 *   有存活引用时删会直接违反约束，也会让记忆行的占位摘要失去可读原文；
 * - `invalidated_memory_units.preimage->>'refId'` 指向它的撤回存档必须还在，
 *   否则「还原被合并的记忆」会还原出一条取不回原文的占位行。
 *
 * 参数用 ISO 字符串：raw `sql` 模板不走列的 encoder，直接传 Date 在某些驱动下
 * 会被系列化成非 timestamptz 字面量。
 */
export async function gcContentRefs(
  db: PostgresJsDatabase,
  options: { ttlDays?: number; limit?: number } = {},
): Promise<ContentRefGcResult> {
  const ttlDays: number = options.ttlDays ?? contentRefsTtlDays();
  const limit: number = options.limit ?? 500;
  const cutoffIso: string = contentRefsGcCutoff(ttlDays).toISOString();
  const rows = (await db.execute(sql`
    DELETE FROM content_refs
    WHERE id IN (
      SELECT c.id
      FROM content_refs c
      WHERE COALESCE(c.last_referenced_at, c._created_at) < ${cutoffIso}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM world_facts w WHERE w.ref_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM experiences e WHERE e.ref_id = c.id)
        AND NOT EXISTS (
          SELECT 1 FROM invalidated_memory_units a
          WHERE a.preimage ->> 'refId' = c.id::text
        )
      ORDER BY COALESCE(c.last_referenced_at, c._created_at)
      LIMIT ${limit}
    )
    RETURNING id
  `)) as unknown as { id: string }[];
  return { deleted: Array.isArray(rows) ? rows.length : 0, ttlDays };
}

import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { apiKeys } from '@server/database/schema';

/**
 * 库内接入凭证的唯一解析入口（v1.93.0）。
 *
 * 两个消费方：控制台的 ApiKeysService（签发/列表/禁用）与 MemoryModule 的
 * ApiKeyDbResolver（openapi 通道鉴权）。哈希规则只写在这里，避免两侧各算一遍
 * 之后悄悄不一致——一旦不一致，签发出的 Key 永远验不过。
 */

export interface ResolvedApiKey {
  id: string;
  agentId: string | null;
  bankId: string | null;
}

export const hashApiKey = (plaintext: string): string =>
  createHash('sha256').update(plaintext).digest('hex');

/** 只认 active；命中后异步刷新 lastUsedAt（失败只影响活跃时间，不影响鉴权结论） */
export async function resolveActiveApiKey(
  db: PostgresJsDatabase,
  plaintext: string,
  onTouchError?: (message: string) => void,
): Promise<ResolvedApiKey | null> {
  const value = (plaintext ?? '').trim();
  if (value.length === 0) return null;

  const rows = await db
    .select({
      id: apiKeys.id,
      agentId: apiKeys.agentId,
      bankId: apiKeys.bankId,
    })
    .from(apiKeys)
    .where(and(eq(apiKeys.keyHash, hashApiKey(value)), eq(apiKeys.status, 'active')));
  const row = rows[0];
  if (!row) return null;

  void db
    .update(apiKeys)
    .set({ lastUsedAt: new Date(), updatedAt: new Date() })
    .where(eq(apiKeys.id, row.id))
    .catch((error: unknown) => {
      onTouchError?.(error instanceof Error ? error.message : String(error));
    });

  return { id: row.id, agentId: row.agentId, bankId: row.bankId };
}

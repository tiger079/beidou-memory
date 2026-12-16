import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { apiKeys } from '@server/database/schema';
import { resolveActiveApiKey } from '@server/modules/memory/api-key.shared';
import { loadKeyBindings, matchAnyKey, matchKey } from '../local-openapi-keys';
import type { McpKeySource } from './mcp-scope';

const logger = new Logger('McpKeySource');

/**
 * MCP 认两种 Key：环境变量 `OPENAPI_API_KEYS` 与控制台签发的库内凭证。
 *
 * v1.94.2 之前这里只数 env（`loadKeyBindings().length`），导致自部署下
 * 「控制台签发 bdk_ 凭证 → 调 /mcp 一律 503」——控制台明明显示启用。
 * 查库失败按「该来源无 Key」处理（fail-closed，不把 DB 抖动变成 500），
 * 但 env 命中不受影响。
 */
export function createMcpKeySource(db: PostgresJsDatabase): McpKeySource {
  return {
    async count(): Promise<number> {
      const envCount: number = loadKeyBindings().length;
      try {
        const rows = await db
          .select({ id: apiKeys.id })
          .from(apiKeys)
          .where(eq(apiKeys.status, 'active'))
          .limit(1);
        return envCount + rows.length;
      } catch (error) {
        logger.warn(
          `库内凭证计数失败，本次按 env 口径判定：${String(error)}`,
        );
        return envCount;
      }
    },

    async matches(token: string, agentId?: string): Promise<boolean> {
      const envMatched: boolean =
        agentId === undefined
          ? matchAnyKey(token) !== null
          : matchKey(token, agentId) !== null;
      if (envMatched) return true;
      if (token.length === 0) return false;

      try {
        const dbKey = await resolveActiveApiKey(db, token);
        if (dbKey === null) return false;
        // 单库路径：凭证必须绑定该 agentId（未绑定 agent 的凭证不得跨库使用）
        if (agentId === undefined) return true;
        return dbKey.agentId === agentId;
      } catch (error) {
        logger.warn(`库内凭证校验失败，按未命中处理：${String(error)}`);
        return false;
      }
    },
  };
}

import type { PostgresJsDatabase } from '@server/database/database.provider';
import { apiCallLogs } from '@server/database/schema';
import type { ApiChannel } from '@shared/api.interface';

/**
 * 通道调用记录的写入单点（v1.93.0）。
 *
 * 调用方散落在 openapi 控制器、MCP 工具守卫、控制台服务里，而控制台模块
 * import 了 MemoryModule，反向注入会成环——所以写入逻辑放在这个纯函数里，
 * 谁拿到 db 谁就能记一行；失败一律吞掉（记录不能反过来打断业务调用）。
 */

export interface ApiCallInput {
  bankId: string | null;
  agentId: string | null;
  channel: ApiChannel;
  operation: string;
  status: string;
  latencyMs: number;
  keyId?: string | null;
  detail?: string | null;
}

const DETAIL_MAX = 500;

export function recordApiCall(
  db: PostgresJsDatabase,
  input: ApiCallInput,
  onError?: (message: string) => void,
): void {
  const detail = input.detail === undefined || input.detail === null
    ? null
    : input.detail.slice(0, DETAIL_MAX);
  void db
    .insert(apiCallLogs)
    .values({
      bankId: input.bankId,
      agentId: input.agentId,
      channel: input.channel,
      operation: input.operation.slice(0, 64),
      status: input.status.slice(0, 20),
      latencyMs: Math.max(0, Math.round(input.latencyMs)),
      keyId: input.keyId ?? null,
      detail,
    })
    .catch((error: unknown) => {
      onError?.(error instanceof Error ? error.message : String(error));
    });
}

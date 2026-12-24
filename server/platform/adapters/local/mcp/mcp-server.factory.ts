import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { McpScope } from './mcp-scope';
import type { McpSessionStore } from './mcp-session';
import {
  registerMemoryTools,
  type McpMemoryServices,
} from './mcp-tools';

export const MCP_SERVER_NAME = 'beidou-memory';
export const MCP_SERVER_VERSION = '1.0.0';

/**
 * 服务端下发给客户端的 instructions（MCP 的 initialize 响应里带回，
 * 客户端会把它拼进模型上下文）。写法对齐官方：先给工具用法顺序，再给边界。
 */
export const MCP_INSTRUCTIONS = [
  '连接的是自部署「北斗」的长期记忆库。',
  '推荐顺序：先用 memory_banks 找到目标记忆库（一个智能体对应一个库，按 name/background 匹配），',
  '再用 memory_recall 召回；需要写入时用 memory_retain，并可用 memory_retain_status 轮询落库结果。',
  '单库路径（/mcp/<agentId>）已绑定智能体，bankId 可省略；多库路径（/mcp）必须传 bankId。',
  '召回结果要保留 id/network 来源标注再注入上下文；lowRelevance=true 或 supersededBy 非空的条目先甄别再采信。',
  '不要编造记忆内容：召回为空就如实说明没有相关记忆。',
].join('');

export function createMemoryMcpServer(input: {
  services: McpMemoryServices;
  scope: McpScope;
  authenticated: boolean;
  recordCall?: (tool: string, outcome: string, latencyMs: number) => void;
}): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    { instructions: MCP_INSTRUCTIONS },
  );
  registerMemoryTools(server, input.services, {
    scope: input.scope,
    authenticated: input.authenticated,
    serverVersion: MCP_SERVER_VERSION,
    recordCall: input.recordCall,
  });
  return server;
}

/**
 * 建一条带会话登记的 Streamable HTTP transport（服务与 HTTP 契约测试共用）。
 *
 * 会话 id 由 transport 在 initialize 时生成，经 `onsessioninitialized` 落表；
 * 这样测试与生产走的是**同一条**建会话代码。
 */
export async function openMcpSession(input: {
  services: McpMemoryServices;
  scope: McpScope;
  authenticated: boolean;
  store: McpSessionStore;
  onError?: (error: Error) => void;
  recordCall?: (tool: string, outcome: string, latencyMs: number) => void;
}): Promise<StreamableHTTPServerTransport> {
  const server: McpServer = createMemoryMcpServer({
    services: input.services,
    scope: input.scope,
    authenticated: input.authenticated,
    recordCall: input.recordCall,
  });
  const transport: StreamableHTTPServerTransport =
    new StreamableHTTPServerTransport({
      sessionIdGenerator: (): string => randomUUID(),
      onsessioninitialized: (sessionId: string): void => {
        input.store.add({
          id: sessionId,
          scope: input.scope,
          handleRequest: (req, res, body) => transport.handleRequest(req, res, body),
          close: async (): Promise<void> => {
            await server.close();
            await transport.close();
          },
        });
      },
    });
  if (input.onError !== undefined) transport.onerror = input.onError;
  await server.connect(transport);
  return transport;
}

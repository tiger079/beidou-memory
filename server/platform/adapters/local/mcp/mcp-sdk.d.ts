/**
 * MCP SDK 的类型桥（仅声明，无运行时代码）。
 *
 * ## 为什么手写而不是引用包内 d.ts
 * `@modelcontextprotocol/sdk@1.32.2` 只提供 `exports` 子路径（`./server/mcp.js` 等），
 * 且包级是 `"type": "module"`、无 `main`；而自部署服务端 tsconfig 是
 * `moduleResolution: "node"`（node10），既不读 `exports` map，`dist/cjs/**` 深路径也解析不到
 * （`typesVersions` 未覆盖这些子路径）。tsconfig 属受保护工程配置，不能为它放宽解析策略，
 * 所以在这里声明我们用到的那一小块 API。
 *
 * ## 运行时：CJS 可加载（已实测，不是「纯 ESM 只能动态 import」）
 * 包级 `"type": "module"` 只影响**裸文件路径**的解析；SDK 同时发布 CJS 产物，且：
 * - `exports['./*']` 含 `require: "./dist/cjs/*"`；
 * - `dist/cjs/package.json` 显式写 `{"type":"commonjs"}`（覆盖包级 module）。
 * 因此 nest/swc 的 CJS 产物 `require('@modelcontextprotocol/sdk/server/mcp.js')` 可用；
 * 本模块用到的 6 个子路径（server/mcp、server/streamableHttp、types、inMemory、
 * client/index、client/streamableHttp）逐个 `require` 均通过，且两条契约测试
 * （`mcp-sdk-client.test.ts` / `mcp-http.test.ts`）就是在 swc CJS 产物下跑的。
 *
 * **风险与处置**：若未来 SDK 大版本移除 CJS 产物（upstream 有此倾向），静态 import 会在
 * `require` 时报 `ERR_REQUIRE_ESM`。届时不需改架构：把本模块的静态 import 改为
 * 启动期 `const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js')`
 * 并缓存。`mcp-runtime.check.ts` 的启动自检会先把这种失败打成 error 级日志并把 `/mcp*`
 * 置为 503 `mcp_unavailable`，不会静默成 404。
 */
declare module '@modelcontextprotocol/sdk/server/mcp.js' {
  import type { ZodRawShape } from 'zod';

  export interface McpToolAnnotations {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  }

  export interface McpTextContent {
    type: 'text';
    text: string;
  }

  export interface McpToolResult {
    content: McpTextContent[];
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  }

  export interface McpServerInfo {
    name: string;
    version: string;
  }

  export interface McpServerOptions {
    instructions?: string;
    capabilities?: Record<string, unknown>;
  }

  export interface McpToolConfig {
    title?: string;
    description?: string;
    inputSchema?: ZodRawShape;
    outputSchema?: ZodRawShape;
    annotations?: McpToolAnnotations;
  }

  export type McpToolHandler = (
    args: Record<string, unknown>,
  ) => Promise<McpToolResult> | McpToolResult;

  export interface RegisteredTool {
    remove(): void;
  }

  export class McpServer {
    constructor(serverInfo: McpServerInfo, options?: McpServerOptions);
    registerTool(
      name: string,
      config: McpToolConfig,
      handler: McpToolHandler,
    ): RegisteredTool;
    connect(transport: unknown): Promise<void>;
    close(): Promise<void>;
  }
}

declare module '@modelcontextprotocol/sdk/server/streamableHttp.js' {
  import type { IncomingMessage, ServerResponse } from 'node:http';

  export interface StreamableHTTPServerTransportOptions {
    sessionIdGenerator?: (() => string) | undefined;
    onsessioninitialized?: (sessionId: string) => void | Promise<void>;
    enableJsonResponse?: boolean;
  }

  export class StreamableHTTPServerTransport {
    constructor(options?: StreamableHTTPServerTransportOptions);
    readonly sessionId: string | undefined;
    onclose: (() => void) | undefined;
    onerror: ((error: Error) => void) | undefined;
    handleRequest(
      req: IncomingMessage,
      res: ServerResponse,
      parsedBody?: unknown,
    ): Promise<void>;
    close(): Promise<void>;
  }
}

declare module '@modelcontextprotocol/sdk/types.js' {
  export const isInitializeRequest: (value: unknown) => boolean;
}

declare module '@modelcontextprotocol/sdk/inMemory.js' {
  export class InMemoryTransport {
    static createLinkedPair(): [InMemoryTransport, InMemoryTransport];
    start(): Promise<void>;
    close(): Promise<void>;
  }
}

declare module '@modelcontextprotocol/sdk/client/streamableHttp.js' {
  export interface StreamableHTTPClientTransportOptions {
    requestInit?: { headers?: Record<string, string> };
  }

  export class StreamableHTTPClientTransport {
    constructor(url: URL, options?: StreamableHTTPClientTransportOptions);
    readonly sessionId: string | undefined;
    /** 发 DELETE 结束服务端会话（close 只断开本地） */
    terminateSession(): Promise<void>;
    close(): Promise<void>;
  }
}

declare module '@modelcontextprotocol/sdk/client/index.js' {
  export interface McpClientInfo {
    name: string;
    version: string;
  }

  export interface McpClientToolInfo {
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
  }

  export interface McpClientCallResult {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  }

  export class Client {
    constructor(info: McpClientInfo, options?: Record<string, unknown>);
    connect(transport: unknown): Promise<void>;
    listTools(params?: Record<string, unknown>): Promise<{
      tools: McpClientToolInfo[];
    }>;
    callTool(params: {
      name: string;
      arguments?: Record<string, unknown>;
    }): Promise<McpClientCallResult>;
    close(): Promise<void>;
  }
}

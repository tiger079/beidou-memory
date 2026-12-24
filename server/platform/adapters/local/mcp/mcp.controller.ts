import {
  Controller,
  Delete,
  Get,
  Inject,
  Logger,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import type { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { LocalMcpService } from './mcp.service';
import {
  authorizeMcpRequest,
  bearerToken,
  envMcpKeySource,
  readMcpEnabled,
  type McpAccess,
  type McpKeySource,
  type McpScope,
} from './mcp-scope';
import type { McpRuntimeStatus } from './mcp-runtime.check';
import type { McpSession, McpSessionStore } from './mcp-session';

/**
 * 控制器需要的最小能力（故意不用具体类做类型）：
 * HTTP 契约测试可以直接传桩实现，跑的是与生产同一条控制器代码。
 */
export interface McpRuntime {
  /** 启动期自检结论（SDK 能否装配）。未就绪时 `/mcp*` 返回 503 而不是静默 404 */
  readonly status: McpRuntimeStatus;
  readonly sessions: McpSessionStore;
  openSession(input: {
    scope: McpScope;
    authenticated: boolean;
  }): Promise<StreamableHTTPServerTransport>;
  resolveAgent(agentId: string): Promise<{ bankId: string }>;
  /** Key 来源（env + 库内凭证）；缺省只认 env，便于 HTTP 契约测试传桩 */
  readonly keySource?: McpKeySource;
}

/**
 * 自部署原生 MCP server（Streamable HTTP）。
 *
 * 两条路径（对齐官方 beidou）：
 * - `POST /mcp`：多库模式，工具参数里带 `bankId`；
 * - `POST /mcp/<agentId>`：单库模式，路径即库，等价 `/openapi/memory/agents/<agentId>/...`。
 *
 * 鉴权复用 openapi 的 per-agent Key（`OPENAPI_API_KEYS`）：单库路径要求 Key 绑定该
 * agentId，多库路径任意有效 Key 即可；未配置 Key 时 503（fail-closed，与 openapi 一致），
 * 纯内网可设 `MCP_REQUIRE_AUTH=false` 免鉴权。
 *
 * openapi 通道保留不动——它是「客户端不支持 MCP」时的兼容通道。
 */
@Controller('mcp')
export class LocalMcpController {
  private readonly logger = new Logger('LocalMcp');

  constructor(@Inject(LocalMcpService) private readonly mcp: McpRuntime) {}

  @Post(['', ':agentId'])
  async handlePost(
    @Req() req: Request,
    @Res() res: Response,
    @Param('agentId') agentId?: string,
  ): Promise<void> {
    if (!this.gate(res)) return;
    const scopeAgentId: string | undefined = agentIdOf(agentId);
    const access: McpAccess = await authorizeMcpRequest(
      {
        token: bearerToken(req.headers.authorization),
        agentId: scopeAgentId,
      },
      this.keySource(),
    );
    if (access.allowed === false) {
      sendError(res, access.status, access.code, access.message);
      return;
    }

    const body: unknown = req.body;
    if (isInitializeRequest(body)) {
      const scope: McpScope | null = await this.scopeOf(res, scopeAgentId);
      if (scope === null) return;
      try {
        const transport: StreamableHTTPServerTransport =
          await this.mcp.openSession({
            scope,
            authenticated: access.authMode === 'key',
          });
        await transport.handleRequest(req, res, body);
      } catch (error) {
        this.logger.warn(`MCP initialize 失败：${String(error)}`);
        if (!res.headersSent) {
          sendJsonRpcError(res, 500, '服务端初始化 MCP 会话失败');
        }
      }
      return;
    }

    const session: McpSession | null = this.sessionOf(res, req);
    if (session === null) return;
    await this.forward(session, req, res, body);
  }

  /** GET = 服务端推送 SSE 流（SDK 要求同一个 session） */
  @Get(['', ':agentId'])
  async handleGet(
    @Req() req: Request,
    @Res() res: Response,
    @Param('agentId') agentId?: string,
  ): Promise<void> {
    if (!this.gate(res)) return;
    const access: McpAccess = await authorizeMcpRequest(
      {
        token: bearerToken(req.headers.authorization),
        agentId: agentIdOf(agentId),
      },
      this.keySource(),
    );
    if (access.allowed === false) {
      sendError(res, access.status, access.code, access.message);
      return;
    }
    const session: McpSession | null = this.sessionOf(res, req);
    if (session === null) return;
    await this.forward(session, req, res, undefined);
  }

  /** DELETE = 客户端主动结束会话 */
  @Delete(['', ':agentId'])
  async handleDelete(
    @Req() req: Request,
    @Res() res: Response,
    @Param('agentId') agentId?: string,
  ): Promise<void> {
    if (!this.gate(res)) return;
    const access: McpAccess = await authorizeMcpRequest(
      {
        token: bearerToken(req.headers.authorization),
        agentId: agentIdOf(agentId),
      },
      this.keySource(),
    );
    if (access.allowed === false) {
      sendError(res, access.status, access.code, access.message);
      return;
    }
    const session: McpSession | null = this.sessionOf(res, req);
    if (session === null) return;
    await this.forward(session, req, res, undefined);
    await this.mcp.sessions.remove(session.id);
  }

  /**
   * 两个前缀闸门，顺序不能换：
   * 1. `MCP_ENABLED=false` → **404**（不是 503）：这时 `/mcp` 应彻底不存在，
   *    与引入 MCP 前的部署行为一致，也方便排障二分；
   * 2. 启用但启动自检失败（SDK 装不起来）→ **503 `mcp_unavailable`** + 明确原因，
   *    绝不能用 404 掩盖（那会被误判成路径写错）。
   */
  /** Key 来源：生产走 McpRuntime 提供的 env + 库内凭证，桩实现缺省只认 env */
  private keySource(): McpKeySource {
    return this.mcp.keySource ?? envMcpKeySource;
  }

  private gate(res: Response): boolean {
    if (!readMcpEnabled()) {
      res.status(404).json({
        error: {
          code: 'mcp_disabled',
          message: 'MCP 未启用（MCP_ENABLED=false）：/mcp 在当前部署不存在',
          timestamp: Date.now(),
        },
      });
      return false;
    }
    if (this.mcp.status.ok === false) {
      res.status(503).json({
        error: {
          code: 'mcp_unavailable',
          message: this.mcp.status.message,
          timestamp: Date.now(),
        },
      });
      return false;
    }
    return true;
  }

  private async scopeOf(
    res: Response,
    agentId: string | undefined,
  ): Promise<McpScope | null> {
    if (agentId === undefined) return { mode: 'multi' };
    try {
      const agent: { bankId: string } = await this.mcp.resolveAgent(agentId);
      return { mode: 'single', agentId, bankId: agent.bankId };
    } catch (error) {
      const message: string =
        error instanceof Error ? error.message : '智能体不可用';
      sendError(res, 404, 'agent_unavailable', message);
      return null;
    }
  }

  private sessionOf(res: Response, req: Request): McpSession | null {
    const header: string | string[] | undefined = req.headers['mcp-session-id'];
    const sessionId: string = Array.isArray(header)
      ? (header[0] ?? '')
      : (header ?? '');
    if (sessionId.trim().length === 0) {
      sendJsonRpcError(
        res,
        400,
        'Bad Request: 缺少 Mcp-Session-Id 头（先发 initialize 请求建立会话）',
      );
      return null;
    }
    const session: McpSession | null = this.mcp.sessions.get(sessionId.trim());
    if (session === null) {
      sendJsonRpcError(
        res,
        404,
        'Session not found：会话不存在或已空闲回收（30 分钟），请重新 initialize',
      );
      return null;
    }
    this.mcp.sessions.touch(session.id);
    return session;
  }

  private async forward(
    session: McpSession,
    req: Request,
    res: Response,
    body: unknown,
  ): Promise<void> {
    try {
      await session.handleRequest(req, res, body);
    } catch (error) {
      this.logger.warn(`MCP 请求失败：${String(error)}`);
      if (!res.headersSent) sendJsonRpcError(res, 500, 'MCP 请求处理失败');
    }
  }
}

/** 空路径段（`/mcp/`）等同于多库模式 */
function agentIdOf(raw: string | undefined): string | undefined {
  const value: string = (raw ?? '').trim();
  return value.length > 0 ? value : undefined;
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
): void {
  res.status(status).json({ error: { code, message, timestamp: Date.now() } });
}

function sendJsonRpcError(res: Response, status: number, message: string): void {
  res.status(status).json({
    jsonrpc: '2.0',
    error: { code: -32000, message },
    id: null,
  });
}

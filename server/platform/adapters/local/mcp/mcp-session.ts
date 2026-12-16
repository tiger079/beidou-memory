import type { IncomingMessage, ServerResponse } from 'node:http';

import type { McpScope } from './mcp-scope';

/**
 * MCP 会话表（`Mcp-Session-Id`）：内存态，单实例。
 *
 * 为什么需要：Streamable HTTP 的有状态模式下，客户端 initialize 拿到 session id 后，
 * 后续 POST/GET/DELETE 都要复用同一个 transport（否则服务端不知道这是同一条流）。
 *
 * 回收策略：空闲 30 分钟回收（`MCP_SESSION_IDLE_MS` 可覆盖），并有上限
 * （`MCP_SESSION_MAX`，缺省 200，超出按最久未用淘汰）——不设上限的会话表
 * 在公网上等于内存泄漏。
 */
export const MCP_SESSION_IDLE_MS = 30 * 60 * 1000;
export const MCP_SESSION_MAX = 200;

export interface McpSession {
  id: string;
  scope: McpScope;
  createdAt: number;
  lastSeenAt: number;
  /** 该会话已建好的 transport.handleRequest（后续 POST/GET/DELETE 直接复用） */
  handleRequest: (
    req: IncomingMessage,
    res: ServerResponse,
    parsedBody?: unknown,
  ) => Promise<void>;
  close: () => Promise<void>;
}

export class McpSessionStore {
  private readonly sessions = new Map<string, McpSession>();

  constructor(
    private readonly idleMs: number = MCP_SESSION_IDLE_MS,
    private readonly max: number = MCP_SESSION_MAX,
  ) {}

  get size(): number {
    return this.sessions.size;
  }

  add(input: {
    id: string;
    scope: McpScope;
    handleRequest: (
      req: IncomingMessage,
      res: ServerResponse,
      parsedBody?: unknown,
    ) => Promise<void>;
    close: () => Promise<void>;
    now?: number;
  }): McpSession {
    const now: number = input.now ?? Date.now();
    if (this.sessions.size >= this.max) {
      const evicted: McpSession | undefined = this.oldest();
      if (evicted !== undefined) {
        this.sessions.delete(evicted.id);
        void evicted.close().catch(() => undefined);
      }
    }
    const session: McpSession = {
      id: input.id,
      scope: input.scope,
      createdAt: now,
      lastSeenAt: now,
      handleRequest: input.handleRequest,
      close: input.close,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  get(id: string): McpSession | null {
    return this.sessions.get(id) ?? null;
  }

  touch(id: string, now: number = Date.now()): void {
    const session: McpSession | undefined = this.sessions.get(id);
    if (session !== undefined) session.lastSeenAt = now;
  }

  /** 主动结束（DELETE /mcp）：先关 transport 再摘除，失败也要摘除 */
  async remove(id: string): Promise<boolean> {
    const session: McpSession | undefined = this.sessions.get(id);
    if (session === undefined) return false;
    this.sessions.delete(id);
    try {
      await session.close();
    } catch {
      // transport 已断开时 close 会抛，不影响摘除
    }
    return true;
  }

  /** 回收空闲会话，返回被回收的 session id（供日志断言） */
  async sweep(now: number = Date.now()): Promise<string[]> {
    const expired: McpSession[] = [...this.sessions.values()].filter(
      (session: McpSession): boolean => now - session.lastSeenAt >= this.idleMs,
    );
    const ids: string[] = [];
    for (const session of expired) {
      this.sessions.delete(session.id);
      ids.push(session.id);
      try {
        await session.close();
      } catch {
        // 同上：连接已断不算回收失败
      }
    }
    return ids;
  }

  /** 进程退出时清理（测试与优雅停机用） */
  async closeAll(): Promise<void> {
    const all: McpSession[] = [...this.sessions.values()];
    this.sessions.clear();
    for (const session of all) {
      try {
        await session.close();
      } catch {
        // 忽略
      }
    }
  }

  private oldest(): McpSession | undefined {
    let found: McpSession | undefined;
    for (const session of this.sessions.values()) {
      if (found === undefined || session.lastSeenAt < found.lastSeenAt) {
        found = session;
      }
    }
    return found;
  }
}

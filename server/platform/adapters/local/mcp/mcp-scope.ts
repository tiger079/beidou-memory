import { loadKeyBindings, matchAnyKey, matchKey } from '../local-openapi-keys';

/**
 * 自部署 MCP 的作用域与鉴权决策（纯逻辑，便于单测）。
 *
 * 两种作用域：
 * - `multi`：`POST /mcp`，工具参数里带 `bankId`（对齐官方 `/mcp`）；
 * - `single`：`POST /mcp/<agentId>`，路径即库，等价 openapi 的
 *   `/openapi/memory/agents/<agentId>/...`（对齐官方 `/mcp/{bank}/`）。
 */
export type McpScope =
  | { mode: 'multi' }
  | { mode: 'single'; agentId: string; bankId: string };

export type McpAuthMode = 'key' | 'open';

export const MCP_DISABLED_MESSAGE =
  '自部署模式未配置 OPENAPI_API_KEYS，MCP 通道已关闭；' +
  '如需接入，请配置 {"<agentId>":"<key>"} 后重启（纯内网可设 MCP_REQUIRE_AUTH=false 免鉴权）';

export const AGENT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `MCP_ENABLED` 缺省为真；显式 false/0/off/no 时 `/mcp*` **直接 404**（不是 503）。
 * 与 `MCP_REQUIRE_AUTH` 的区别：那个是「通道开着但不验 Key」，这个是「通道整个不启用」——
 * 用于两件事：「不用 MCP 的部署」行为与引入 MCP 前完全一致；排障时二分
 * （404 = 未启用；401/503 = 已启用，但鉴权或运行时有问题）。
 */
export function readMcpEnabled(
  raw: string | undefined = process.env.MCP_ENABLED,
): boolean {
  return parseEnabled(raw, true);
}

const FALSE_VALUES: string[] = ['false', '0', 'off', 'no', 'n'];

/** 缺省/空串/无法识别 → 取 fallback；只有显式 false/0/off/no 才算关闭 */
function parseEnabled(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const value: string = raw.trim().toLowerCase();
  if (value.length === 0) return fallback;
  return !FALSE_VALUES.includes(value);
}

/**
 * `MCP_REQUIRE_AUTH` 缺省为真（fail-closed，与 openapi 一致）；
 * 仅显式写 false/0/off/no 时关闭，供纯内网部署免鉴权。
 */
export function readMcpRequireAuth(
  raw: string | undefined = process.env.MCP_REQUIRE_AUTH,
): boolean {
  return parseEnabled(raw, true);
}

export type McpAccess =
  | { allowed: true; authMode: McpAuthMode }
  | { allowed: false; status: 400 | 401 | 503; code: string; message: string };

/**
 * 鉴权决策。`matched` 由调用方用 `matchKey` / `matchAnyKey` 算出（那里才碰缓存），
 * 本函数只做判定，保证每条分支可单测。
 */
export function decideMcpAccess(input: {
  agentId?: string;
  requireAuth: boolean;
  keyCount: number;
  matched: boolean;
}): McpAccess {
  if (input.agentId !== undefined && !AGENT_ID_PATTERN.test(input.agentId)) {
    return {
      allowed: false,
      status: 400,
      code: 'invalid_agent_id',
      message: '路径中的 agentId 必须是合法 UUID',
    };
  }
  if (!input.requireAuth) {
    return { allowed: true, authMode: 'open' };
  }
  if (input.keyCount === 0) {
    return {
      allowed: false,
      status: 503,
      code: 'mcp_disabled',
      message: MCP_DISABLED_MESSAGE,
    };
  }
  if (!input.matched) {
    return {
      allowed: false,
      status: 401,
      code: input.agentId === undefined ? 'invalid_key' : 'agent_scope_denied',
      message:
        input.agentId === undefined
          ? 'API Key 无效（需 Authorization: Bearer <key>）'
          : 'API Key 无效或无权访问该智能体（单库路径要求 Key 绑定该 agentId）',
    };
  }
  return { allowed: true, authMode: 'key' };
}

/** 从请求头取 Bearer token */
export function bearerToken(header: string | undefined): string {
  if (header === undefined) return '';
  const value: string = header.trim();
  if (!value.toLowerCase().startsWith('bearer ')) return '';
  return value.slice('bearer '.length).trim();
}

/**
 * 有效 Key 来源。env（同步、带缓存）与控制台签发的库内凭证（异步查表）
 * 统一成同一接口，`decideMcpAccess` 保持纯函数、不碰 DB。
 */
export interface McpKeySource {
  /** >0 表示通道已开启；两份来源都为 0 才 503 */
  count(): Promise<number>;
  /** 单库路径要求绑定该 agentId；多库路径任意有效 Key 即命中 */
  matches(token: string, agentId?: string): Promise<boolean>;
}

/** 只看 `OPENAPI_API_KEYS`（历史行为，也是未装配 DB 来源时的兜底） */
export const envMcpKeySource: McpKeySource = {
  count: async (): Promise<number> => loadKeyBindings().length,
  matches: async (token: string, agentId?: string): Promise<boolean> =>
    agentId === undefined
      ? matchAnyKey(token) !== null
      : matchKey(token, agentId) !== null,
};

/**
 * 控制器入口：读环境开关 + 交给 `decideMcpAccess` 判定。
 * Key 来源由调用方注入（生产是 env + 库内凭证），缺省只认 env。
 */
export async function authorizeMcpRequest(
  input: { token: string; agentId?: string },
  source: McpKeySource = envMcpKeySource,
): Promise<McpAccess> {
  if (!readMcpRequireAuth()) {
    return decideMcpAccess({
      agentId: input.agentId,
      requireAuth: false,
      keyCount: 0,
      matched: false,
    });
  }
  // 先试匹配（env 命中即省一次查库），未命中再数总量决定 401 还是 503
  const matched: boolean = await source.matches(input.token, input.agentId);
  const keyCount: number = matched ? 1 : await source.count();
  return decideMcpAccess({
    agentId: input.agentId,
    requireAuth: true,
    keyCount,
    matched,
  });
}

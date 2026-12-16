/**
 * MCP 连接串的**单一事实源**（v1.65.0）。
 *
 * 放在 `shared/` 而不是页面里：字符串必须与真实路由一致
 * （单库 `/mcp/<agentId>`、多库 `/mcp`），而示例文本最容易被各页面抄歪；
 * 放共享层还能被 `server/tests` 直接单测（前端页面文件不参与单测编译）。
 *
 * 不依赖 `window`：`baseUrl` 由调用方给（页面传 `resolveAppUrl(...)` 的结果），
 * 因此托管构建（无 `/mcp` 路由）也不会因为 import 就报错。
 */

export interface McpConnectionItem {
  /** 场景说明（单库/多库差异一句话） */
  label: string;
  /** 真实 URL */
  url: string;
  /** 可直接粘贴执行的命令 */
  command: string;
  /** 该场景是否需要显式 bankId */
  requiresBankId: boolean;
}

export const MCP_SINGLE_BANK_PATH = '/mcp/<agentId>';
export const MCP_MULTI_BANK_PATH = '/mcp';

/**
 * 智能体名 → 命令里的 server 名（小写、非字母数字转 -、最长 24）。
 * 中文名（或无可用字符）回退成 `memory-<agentId 前 8 位>`：不能一律叫 `memory`，
 * 否则同一台机器接入多个智能体会互相覆盖。
 */
export function slugAgentName(name: string, agentId: string): string {
  const slug: string = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 24)
    .replace(/-+$/gu, '');
  if (slug.length > 0) return slug;
  return `memory-${agentId.replace(/-/gu, '').slice(0, 8)}`;
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/u, '');
}

function commandOf(serverName: string, url: string): string {
  return `claude mcp add --transport http ${serverName} ${url} --header "Authorization: Bearer <Key>"`;
}

/**
 * 两条连接：单库（路径已绑智能体，工具里可省略 bankId）与多库（工具参数必须带 bankId）。
 * 顺序固定为单库在前——文档与接入卡都按这个顺序讲。
 */
export function buildMcpConnections(input: {
  agentId: string;
  agentName: string;
  baseUrl: string;
  bankId?: string;
}): McpConnectionItem[] {
  const base: string = trimBase(input.baseUrl);
  const slug: string = slugAgentName(input.agentName, input.agentId);
  const singleUrl: string = `${base}/mcp/${input.agentId}`;
  const multiUrl: string = `${base}/mcp`;
  return [
    {
      label: '单库路径（路径已绑定智能体，工具里可省略 bankId）',
      url: singleUrl,
      command: commandOf(slug, singleUrl),
      requiresBankId: false,
    },
    {
      label: '多库路径（工具参数必须传 bankId）',
      url: multiUrl,
      command: commandOf(`${slug}-multi`, multiUrl),
      requiresBankId: true,
    },
  ];
}

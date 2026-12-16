import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * 自部署 openapi Key 的解析与匹配（单点）。
 *
 * 两种配置格式，向后兼容：
 * - `keyA,keyB`（旧）：任何有效 Key 可访问全部智能体。托管形态靠平台网关按
 *   agentId 字面路径做 scope 隔离，自部署没有网关，旧格式等于没有隔离。
 * - `{"<agentId>":"<key>"}`（新，推荐）：每枚 Key 只授权所属智能体，
 *   跨智能体请求在应用内被拒绝，等价于网关的 scope 语义。
 *
 * 值可以是单个字符串或字符串数组（一个智能体多枚 Key，便于轮换）。
 *
 * 解析**只在启动期做一次**（`assertOpenApiKeys`）：配置写坏时进程立刻退出并给出
 * 可读错误，而不是每个请求都解析、在请求期抛 500。运行期只读缓存。
 */

export interface OpenApiKeyBinding {
  /** 该 Key 允许访问的 agentId；`'*'` 表示旧格式的无隔离 Key */
  agentId: string;
  key: string;
}

export interface OpenApiKeySummary {
  keys: number;
  /** 全部绑定都带具体 agentId（旧格式的 `*` 视为无隔离） */
  isolated: boolean;
}

const LEGACY_AGENT_ID = '*';

/**
 * 旧格式（逗号分隔）的 Key 形状：`openssl rand -hex 24` 产物是 48 位十十六进制。
 * 不是为了保密强度（真正校验靠比对），而是让「写坏的配置」在启动期暴露：
 * 例如把 JSON 写成了 `not-json`，若当成一枚 Key 接受，会静默变成「无人能连」。
 */
const LEGACY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,}$/;

let cachedBindings: OpenApiKeyBinding[] | null = null;

export function readKeyBindings(): OpenApiKeyBinding[] {
  const raw: string = (process.env.OPENAPI_API_KEYS ?? '').trim();
  if (raw.length === 0) return [];

  if (raw.startsWith('{')) {
    return parseBindingMap(raw);
  }
  const tokens: string[] = raw
    .split(',')
    .map((item: string) => item.trim())
    .filter((item: string) => item.length > 0);
  const illegal: string[] = tokens.filter(
    (token: string) => !LEGACY_KEY_PATTERN.test(token),
  );
  if (tokens.length === 0 || illegal.length > 0) {
    throw new Error(
      'OPENAPI_API_KEYS 无法识别：既不是 {"<agentId>":"<key>"}（JSON 格式），' +
        '也不是合法的 Key 列表（Key ≥16 位、仅字母数字与 _-）。' +
        '生成：openssl rand -hex 24',
    );
  }
  return tokens.map(
    (key: string): OpenApiKeyBinding => ({ agentId: LEGACY_AGENT_ID, key }),
  );
}

function parseBindingMap(raw: string): OpenApiKeyBinding[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      'OPENAPI_API_KEYS 不是合法 JSON：期望 {"<agentId>":"<key>"}，或逗号分隔的 Key 列表',
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('OPENAPI_API_KEYS 期望对象 {"<agentId>":"<key>"}');
  }
  const bindings: OpenApiKeyBinding[] = [];
  for (const [rawAgentId, value] of Object.entries(parsed)) {
    const agentId: string = rawAgentId.trim();
    if (agentId.length === 0) {
      throw new Error('OPENAPI_API_KEYS 存在空 agentId：键必须是智能体 id');
    }
    const keys: unknown[] = Array.isArray(value) ? value : [value];
    for (const item of keys) {
      if (typeof item !== 'string' || item.trim().length === 0) continue;
      bindings.push({ agentId, key: item.trim() });
    }
  }
  if (bindings.length === 0) {
    throw new Error('OPENAPI_API_KEYS 未解析出任何有效 Key');
  }
  return bindings;
}

/**
 * 启动期校验并缓存。配置非法时抛错 → 进程启动即退出（可读错误，不是请求期 500）。
 */
export function assertOpenApiKeys(): OpenApiKeySummary {
  const raw: string = (process.env.OPENAPI_API_KEYS ?? '').trim();
  if (raw.length === 0) {
    cachedBindings = [];
    return { keys: 0, isolated: false };
  }
  cachedBindings = readKeyBindings();
  return {
    keys: cachedBindings.length,
    isolated: cachedBindings.every(
      (binding) => binding.agentId !== LEGACY_AGENT_ID,
    ),
  };
}

/**
 * 运行期读取（只读缓存）。未经启动期校验时惰性解析一次，
 * 供单测/脚本直接调用；配置非法仍抛错（此时说明调用方绕过了启动流程）。
 */
export function loadKeyBindings(): OpenApiKeyBinding[] {
  if (cachedBindings === null) cachedBindings = readKeyBindings();
  return cachedBindings;
}

/** 仅供测试/热更新场景：丢弃缓存 */
export function resetKeyBindingsCache(): void {
  cachedBindings = null;
}

/** 摘要后定长比较，避免按字符提前返回泄漏长度与前缀 */
function keyEquals(token: string, key: string): boolean {
  const digest = (value: string): Buffer =>
    createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(token), digest(key));
}

/**
 * 校验 Key 是否有效，以及是否有权访问 `agentId`。
 *
 * - 旧格式（`*`）：有效即放行（无隔离，保持向后兼容）；
 * - 具体绑定：路径必须解析出 agentId 且与之相等；**解析不出即拒绝**——
 *   否则任何有效 Key 都能访问不带 agentId 段的 openapi 路径（v1.55.2 的 P1-1）。
 * - 同一枚 Key 可绑定多个智能体：不匹配就继续找，不能在首个命中时提前返回 null。
 *
 * 返回匹配到的绑定；无匹配返回 null。
 */
export function matchKey(
  token: string,
  agentId: string | undefined,
): OpenApiKeyBinding | null {
  if (token.length === 0) return null;
  const bindings: OpenApiKeyBinding[] = loadKeyBindings();
  for (const binding of bindings) {
    if (!keyEquals(token, binding.key)) continue;
    if (binding.agentId === LEGACY_AGENT_ID) return binding;
    if (agentId !== undefined && binding.agentId === agentId) return binding;
  }
  return null;
}

/**
 * 只校验「是不是一枚有效 Key」，不要求绑定关系。
 *
 * 给多库 MCP 路径（`/mcp`）用：该模式下工具参数自带 `bankId`，不存在
 * 「跨智能体越权」问题；单库路径（`/mcp/<agentId>`）仍必须走 `matchKey`。
 */
export function matchAnyKey(token: string): OpenApiKeyBinding | null {
  if (token.length === 0) return null;
  for (const binding of loadKeyBindings()) {
    if (keyEquals(token, binding.key)) return binding;
  }
  return null;
}

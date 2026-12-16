import { createMemoryMcpServer, MCP_SERVER_VERSION } from './mcp-server.factory';
import { MCP_TOOL_NAMES, type McpMemoryServices } from './mcp-tools';
import type { McpScope } from './mcp-scope';

/**
 * 启动期 MCP 运行时自检。
 *
 * 为什么要它：MCP 依赖一个**外部 SDK**（`@modelcontextprotocol/sdk`），而它在
 * 我们的 CommonJS 服务端里能否加载取决于包本身是否带 CJS 产物（见
 * `mcp-sdk.d.ts` 的注释与 dev-handbook §2.16）。装配期失败若只在首个请求暴露，
 * 现象是「客户端拿到奇怪响应 / 看起来像 404」，排障会先怀疑路径与 Key。
 *
 * 本探针只做**纯内存装配**（建 server + 注册六个工具，不连 DB、不连传输），
 * 因此可以在 `onModuleInit` 里同步执行（不拖启动）。失败时：
 * - 打 error 日志并给出原因；
 * - `/mcp*` 统一返回 **503 `mcp_unavailable`**（而不是 404）——明确区分
 *   「未启用（MCP_ENABLED=false）→ 404」与「启用了但装不起来 → 503」。
 */
export interface McpRuntimeStatus {
  ok: boolean;
  toolCount: number;
  message: string;
}

export const MCP_TOOL_COUNT: number = MCP_TOOL_NAMES.length;

const PROBE_SCOPE: McpScope = { mode: 'multi' };

/** 探针不应触达业务：任何调用都直接抛，避免自检误读/误写数据 */
function probeServices(): McpMemoryServices {
  const forbid = (): never => {
    throw new Error('MCP 启动自检不应调用业务服务');
  };
  return {
    listBanks: async () => forbid(),
    recall: async () => forbid(),
    retain: async () => forbid(),
    retainStatus: async () => forbid(),
    skillTrial: async () => forbid(),
    resolveAgent: async () => forbid(),
  };
}

export function probeMcpRuntime(): McpRuntimeStatus {
  try {
    createMemoryMcpServer({
      services: probeServices(),
      scope: PROBE_SCOPE,
      authenticated: false,
    });
    return {
      ok: true,
      toolCount: MCP_TOOL_COUNT,
      message: `MCP 就绪：${MCP_TOOL_COUNT} 个工具（server ${MCP_SERVER_VERSION}）`,
    };
  } catch (error) {
    const reason: string =
      error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      toolCount: 0,
      message:
        `MCP 运行时不可用：${reason}。请确认 @modelcontextprotocol/sdk 已随包安装` +
        '（必须是直接依赖，导出包会剔除平台包）；若 SDK 升级后移除了 CJS 产物，' +
        '需把本模块的静态 import 改为动态 import() 并缓存（见 dev-handbook §2.16）',
    };
  }
}

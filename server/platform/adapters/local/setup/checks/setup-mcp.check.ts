import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  createMemoryMcpServer,
  MCP_SERVER_VERSION,
} from '../../mcp/mcp-server.factory';
import { readMcpEnabled } from '../../mcp/mcp-scope';
import { MCP_TOOL_COUNT } from '../../mcp/mcp-runtime.check';
import {
  MCP_TOOL_NAMES,
  type McpMemoryServices,
} from '../../mcp/mcp-tools';
import type { McpScope } from '../../mcp/mcp-scope';
import type { SetupFinding, SetupGroupResult } from '../setup.types';

/**
 * MCP 通道体检（v1.65.0，归属 `local`）。
 *
 * 做的是**真实握手**：用官方 SDK 的 `Client` + `InMemoryTransport` 连到真实
 * `createMemoryMcpServer()`，跑一遍 `initialize` → `tools/list`，报告工具数与耗时。
 * 不是「检查端口通不通」，也不是读配置猜——`MCP_ENABLED=true` 但 SDK 装配失败、
 * 工具注册少一个，这里都会红。
 *
 * 三条边界：
 * 1. **不连 DB**：业务侧传桩实现（工具注册不触达业务），所以这组可以和库体检并发；
 * 2. **`MCP_ENABLED=false` → `skip`**，不是 fail/warn：关掉通道的部署不该永远黄，
 *    也不该让它看起来像坏了（v1.65.0 用户明确要求）；
 * 3. **不可修**：`fixActions` 恒为空——通道不通只能看日志改配置，没有自动修复动作。
 */

const PROBE_TIMEOUT_MS = 5000;

function probeServices(): McpMemoryServices {
  const forbid = (): never => {
    throw new Error('MCP 体检不应调用业务服务');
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

interface HandshakeResult {
  toolCount: number;
  handshakeMs: number;
  serverVersion: string;
  toolNames: string[];
}

async function handshake(): Promise<HandshakeResult> {
  const scope: McpScope = { mode: 'multi' };
  const server = createMemoryMcpServer({
    services: probeServices(),
    scope,
    authenticated: true,
  });
  const client = new Client({ name: 'setup-health', version: '0.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const startedAt: number = Date.now();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const listed = await client.listTools();
    const tools = listed.tools ?? [];
    return {
      toolCount: tools.length,
      handshakeMs: Date.now() - startedAt,
      serverVersion: MCP_SERVER_VERSION,
      toolNames: tools.map((tool) => tool.name),
    };
  } finally {
    await client.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

export async function collectMcpEndpoint(): Promise<SetupGroupResult> {
  if (!readMcpEnabled()) {
    return {
      status: 'skip',
      findings: [
        {
          code: 'mcp_disabled_by_env',
          message:
            'MCP 通道已关闭（MCP_ENABLED=false），本组跳过；需要时把开关置 true 并重启即可启用',
          severity: 'info',
        },
      ],
      fixActions: [],
      detail: { enabled: false, note: 'MCP_ENABLED=false' },
    };
  }

  try {
    const result: HandshakeResult = await Promise.race([
      handshake(),
      new Promise<HandshakeResult>((_resolve, reject) => {
        setTimeout(
          () => reject(new Error(`握手超时（>${PROBE_TIMEOUT_MS}ms）`)),
          PROBE_TIMEOUT_MS,
        );
      }),
    ]);
    const findings: SetupFinding[] = [];
    if (result.toolCount !== MCP_TOOL_COUNT) {
      findings.push({
        code: 'mcp_tool_count_mismatch',
        message: `工具数不符：握手拿到 ${result.toolCount} 个，期望 ${MCP_TOOL_COUNT} 个（${MCP_TOOL_NAMES.join(' / ')}）`,
        severity: 'fail',
      });
    }
    return {
      status: findings.length > 0 ? 'fail' : 'ok',
      findings:
        findings.length > 0
          ? findings
          : [
              {
                code: 'mcp_ready',
                message: `MCP 通道正常：${result.toolCount} 个工具，握手 ${result.handshakeMs}ms（server ${result.serverVersion}）`,
                severity: 'info',
              },
            ],
      fixActions: [],
      detail: {
        enabled: true,
        toolCount: result.toolCount,
        expectedToolCount: MCP_TOOL_COUNT,
        handshakeMs: result.handshakeMs,
        serverVersion: result.serverVersion,
        toolNames: result.toolNames,
        singleBankPath: '/mcp/<agentId>',
        multiBankPath: '/mcp',
      },
    };
  } catch (error) {
    const reason: string = error instanceof Error ? error.message : String(error);
    return {
      status: 'fail',
      findings: [
        {
          code: 'mcp_handshake_failed',
          message: `MCP 握手失败：${reason}；到容器里看启动日志的 error 行（SDK 装配失败会打「MCP 运行时不可用」）`,
          severity: 'fail',
        },
      ],
      fixActions: [],
      detail: { enabled: true },
    };
  }
}

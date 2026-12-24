/**
 * 自部署 MCP **真机契约测试**：用官方 SDK 的 Client + InMemoryTransport
 * 对真实 `createMemoryMcpServer` 走一遍
 * initialize → tools/list → tools/call（banks / recall / retain / scope 拒绝）。
 *
 * 为什么不是 mock：`mcp-sdk.d.ts` 是手写的类型桥，这里用真 SDK 跑通可以立刻发现
 * 声明与实现漂移；同时它就是轮 1 要求的「本地 SDK client 跑通记录」（`node --test`
 * 输出里的 `MCP 客户端记录` 一行）。
 *
 * 业务侧用桩实现（无 DB）——工具层的职责是参数校验/作用域收敛/结果整形，
 * 业务正确性由 MemoryModule 自己的单测与自部署门禁覆盖。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  createMemoryMcpServer,
  MCP_SERVER_NAME,
} from '@server/platform/adapters/local/mcp/mcp-server.factory';
import {
  MCP_TOOL_NAMES,
  type McpMemoryServices,
  type McpRecallParams,
  type McpRetainParams,
  type McpSkillTrialParams,
} from '@server/platform/adapters/local/mcp/mcp-tools';
import type { McpScope } from '@server/platform/adapters/local/mcp/mcp-scope';

const BANK_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const BANK_B = 'bbbbbbbb-2222-4222-8222-222222222222';
const AGENT_A = '11111111-1111-4111-8111-111111111111';
const GUID = '33333333-3333-4333-8333-333333333333';

interface CallLog {
  recall: McpRecallParams[];
  retain: McpRetainParams[];
  skillTrial: McpSkillTrialParams[];
}

function stubServices(log: CallLog): McpMemoryServices {
  return {
    listBanks: async () => [
      { id: BANK_A, name: '防火墙库', background: '日志分析', isShared: false, agentCount: 1 },
      { id: BANK_B, name: '其它库', background: '', isShared: true, agentCount: 2 },
    ],
    recall: async (params: McpRecallParams) => {
      log.recall.push(params);
      return {
        truncated: false,
        usedTokens: 42,
        tokenBudget: params.tokenBudget ?? 2000,
        items: [
          {
            id: 'mem-1',
            network: 'world_fact',
            content: '边界防火墙封禁流程：核对通报编号后在出口设备封禁源 IP。',
            sourceRef: 'e2e',
            occurredAt: '2026-12-01',
            entities: ['防火墙'],
          },
        ],
      };
    },
    retain: async (params: McpRetainParams) => {
      log.retain.push(params);
      return { auditId: GUID, status: 'accepted' };
    },
    retainStatus: async () => ({
      auditId: GUID,
      status: 'ok',
      detail: null,
      createdAt: '2026-12-10T00:00:00.000Z',
    }),
    skillTrial: async (params: McpSkillTrialParams) => {
      log.skillTrial.push(params);
      return {
        status: 'accepted',
        eta: 0.6,
        trialsAttempted: 2,
        trialsPassed: 1,
        cardStatus: 'candidate',
      };
    },
    resolveAgent: async (agentId: string) => ({ bankId: BANK_A, agentId }),
  } as McpMemoryServices;
}

async function connectPair(
  scope: McpScope,
  log: CallLog,
): Promise<{ client: Client; handshakeMs: number }> {
  const server = createMemoryMcpServer({
    services: stubServices(log),
    scope,
    authenticated: true,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);

  const client = new Client({ name: 'sdk-client-test', version: '1.0.0' });
  const startedAt: number = Date.now();
  await client.connect(clientTransport);
  return { client, handshakeMs: Date.now() - startedAt };
}

function payloadOf(result: {
  content?: Array<{ type: string; text?: string }>;
}): Record<string, unknown> {
  const text: string = result.content?.[0]?.text ?? '';
  return JSON.parse(text) as Record<string, unknown>;
}

test('SDK 客户端：initialize → tools/list（6 个工具）→ banks / recall 真实调用', async () => {
  const log: CallLog = { recall: [], retain: [], skillTrial: [] };
  const { client, handshakeMs } = await connectPair({ mode: 'multi' }, log);

  const listed = await client.listTools();
  const names: string[] = listed.tools.map((tool) => tool.name).sort();
  assert.equal(listed.tools.length, MCP_TOOL_NAMES.length);
  assert.deepEqual(names, [...MCP_TOOL_NAMES].sort());

  const whoami = await client.callTool({ name: 'memory_whoami', arguments: {} });
  const whoamiPayload: Record<string, unknown> = payloadOf(whoami);
  assert.equal(whoamiPayload.mode, 'multi');
  assert.equal(whoamiPayload.authenticated, true);

  const banks = await client.callTool({ name: 'memory_banks', arguments: {} });
  const bankItems = payloadOf(banks).items as Array<Record<string, unknown>>;
  assert.equal(bankItems.length, 2);
  assert.equal(bankItems[0].id, BANK_A);

  const recall = await client.callTool({
    name: 'memory_recall',
    arguments: { bankId: BANK_A, query: '封禁流程', tokenBudget: 1200 },
  });
  const recallPayload: Record<string, unknown> = payloadOf(recall);
  const items = recallPayload.items as Array<Record<string, unknown>>;
  assert.equal(items.length, 1);
  assert.match(String(items[0].content), /封禁/u);
  assert.equal(recallPayload.tokenBudget, 1200);
  // dedup 在 service 层固定为 false（与 openapi 通道一致），工具入参不暴露该开关
  assert.equal(log.recall[0]?.bankId, BANK_A);

  const retain = await client.callTool({
    name: 'memory_retain',
    arguments: { bankId: BANK_A, content: '封禁流程已复核', source: 'sdk-client-test' },
  });
  const retainPayload: Record<string, unknown> = payloadOf(retain);
  assert.equal(retainPayload.status, 'accepted');
  assert.equal(retainPayload.auditId, GUID);
  assert.equal(log.retain[0]?.source, 'sdk-client-test');

  console.log(
    `MCP 客户端记录：server=${MCP_SERVER_NAME} 握手=${handshakeMs}ms 工具=${listed.tools.length} ` +
      `banks=${bankItems.length} recall=${items.length} retain=${String(retainPayload.status)}`,
  );

  await client.close();
});

test('SDK 客户端：单库路径按作用域收敛，越权 bankId 直接 isError', async () => {
  const log: CallLog = { recall: [], retain: [], skillTrial: [] };
  const { client } = await connectPair(
    { mode: 'single', agentId: AGENT_A, bankId: BANK_A },
    log,
  );

  // 省略 bankId → 用路径上的库
  await client.callTool({
    name: 'memory_recall',
    arguments: { query: '封禁流程' },
  });
  assert.equal(log.recall[0]?.bankId, BANK_A);

  // 传别人的 bankId → 拒绝，且不会触达业务层
  const denied = await client.callTool({
    name: 'memory_recall',
    arguments: { bankId: BANK_B, query: '封禁流程' },
  });
  assert.equal(denied.isError, true);
  assert.match(String(denied.content?.[0]?.text), /不接受其它 bankId/u);
  assert.equal(log.recall.length, 1);

  // 单库路径只看到自己的库
  const banks = await client.callTool({ name: 'memory_banks', arguments: {} });
  const items = payloadOf(banks).items as Array<Record<string, unknown>>;
  assert.deepEqual(
    items.map((item) => item.id),
    [BANK_A],
  );

  // 多库模式下技能试验必须传 agentId；单库模式用路径上的智能体
  await client.callTool({
    name: 'memory_skill_trial',
    arguments: { skillCardId: GUID, outcome: 'pass' },
  });
  assert.equal(log.skillTrial[0]?.agentId, AGENT_A);
  assert.equal(log.skillTrial[0]?.bankId, BANK_A);

  await client.close();
});

test('SDK 客户端：多库模式技能试验缺 agentId → isError 并给出改法', async () => {
  const log: CallLog = { recall: [], retain: [], skillTrial: [] };
  const { client } = await connectPair({ mode: 'multi' }, log);
  const result = await client.callTool({
    name: 'memory_skill_trial',
    arguments: { skillCardId: GUID, outcome: 'fail' },
  });
  assert.equal(result.isError, true);
  assert.match(String(result.content?.[0]?.text), /必须传 agentId/u);
  assert.equal(log.skillTrial.length, 0);
  await client.close();
});

/**
 * MCP **HTTP 传输**契约测试：真实 express + 真实 StreamableHTTPClientTransport。
 *
 * `mcp-sdk-client.test.ts` 验的是进程内协议（工具集/作用域），这里补上它测不到的部分：
 * - POST /mcp 的 initialize → 拿 `Mcp-Session-Id` → 后续请求复用同一会话；
 * - 鉴权三态：未配置 Key → 503、Key 不对/绑定不符 → 401、MCP_REQUIRE_AUTH=false → 放行；
 * - 结束会话走 DELETE。
 *
 * 控制器与建会话逻辑都是生产同一份代码（`LocalMcpController` + `openMcpSession`），
 * 只有业务 service 是桩（无 DB）。
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express, { type Express } from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  LocalMcpController,
  type McpRuntime,
} from '@server/platform/adapters/local/mcp/mcp.controller';
import { openMcpSession } from '@server/platform/adapters/local/mcp/mcp-server.factory';
import { McpSessionStore } from '@server/platform/adapters/local/mcp/mcp-session';
import type { McpRuntimeStatus } from '@server/platform/adapters/local/mcp/mcp-runtime.check';
import type { McpMemoryServices } from '@server/platform/adapters/local/mcp/mcp-tools';
import type { McpScope, McpKeySource } from '@server/platform/adapters/local/mcp/mcp-scope';
import { resetKeyBindingsCache } from '@server/platform/adapters/local/local-openapi-keys';

const AGENT_A = '11111111-1111-4111-8111-111111111111';
const AGENT_B = '22222222-2222-4222-8222-222222222222';
const BANK_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const KEY_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const KEY_WRONG = 'ffffffffffffffffffffffffffffffffffffffff';

function stubServices(): McpMemoryServices {
  return {
    listBanks: async () => [
      { id: BANK_A, name: '防火墙库', background: '', isShared: false, agentCount: 1 },
    ],
    recall: async () => ({
      truncated: false,
      usedTokens: 12,
      tokenBudget: 2000,
      items: [
        {
          id: 'mem-1',
          network: 'world_fact',
          content: '边界防火墙封禁流程',
          sourceRef: 'http-test',
          occurredAt: null,
          entities: ['防火墙'],
        },
      ],
    }),
    retain: async () => ({ auditId: BANK_A, status: 'accepted' }),
    retainStatus: async () => ({
      auditId: BANK_A,
      status: 'ok',
      detail: null,
      createdAt: '2026-12-10T00:00:00.000Z',
    }),
    skillTrial: async () => ({
      status: 'accepted',
      eta: 0.5,
      trialsAttempted: 1,
      trialsPassed: 1,
      cardStatus: 'candidate',
    }),
    resolveAgent: async () => ({ bankId: BANK_A }),
  };
}

interface Harness {
  baseUrl: string;
  store: McpSessionStore;
  close: () => Promise<void>;
}

async function startHarness(options?: {
  status?: McpRuntimeStatus;
  keySource?: McpKeySource;
}): Promise<Harness> {
  const store = new McpSessionStore();
  const services: McpMemoryServices = stubServices();
  const runtime: McpRuntime = {
    status: options?.status ?? {
      ok: true,
      toolCount: 6,
      message: 'MCP 就绪：6 个工具',
    },
    sessions: store,
    async openSession(input: {
      scope: McpScope;
      authenticated: boolean;
    }): Promise<Awaited<ReturnType<typeof openMcpSession>>> {
      return openMcpSession({
        services,
        scope: input.scope,
        authenticated: input.authenticated,
        store,
      });
    },
    resolveAgent: async () => ({ bankId: BANK_A }),
    ...(options?.keySource === undefined
      ? {}
      : { keySource: options.keySource }),
  };
  const controller = new LocalMcpController(runtime);
  const app: Express = express();
  app.use(express.json({ limit: '4mb' }));
  app.post('/mcp', (req, res) => void controller.handlePost(req, res, undefined));
  app.post('/mcp/:agentId', (req, res) =>
    void controller.handlePost(req, res, req.params.agentId),
  );
  app.get('/mcp', (req, res) => void controller.handleGet(req, res, undefined));
  app.get('/mcp/:agentId', (req, res) =>
    void controller.handleGet(req, res, req.params.agentId),
  );
  app.delete('/mcp', (req, res) =>
    void controller.handleDelete(req, res, undefined),
  );
  app.delete('/mcp/:agentId', (req, res) =>
    void controller.handleDelete(req, res, req.params.agentId),
  );
  const server: Server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port: number = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    store,
    close: async (): Promise<void> => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.closeAll();
    },
  };
}

function configureKeys(value: string | undefined): void {
  if (value === undefined) delete process.env.OPENAPI_API_KEYS;
  else process.env.OPENAPI_API_KEYS = value;
  resetKeyBindingsCache();
}

function clearAuthEnv(): void {
  configureKeys(undefined);
  delete process.env.MCP_REQUIRE_AUTH;
  delete process.env.MCP_ENABLED;
}

test('HTTP：库内签发的 bdk_ 凭证（无 env）走通 initialize，跨智能体 401', async () => {
  clearAuthEnv();
  // 模刻 createMcpKeySource：只认这一枚 bdk_ 凭证，且只绑定 AGENT_A
  const dbBacked: McpKeySource = {
    count: async (): Promise<number> => 1,
    matches: async (token: string, agentId?: string): Promise<boolean> =>
      token === 'bdk_test_token' &&
      (agentId === undefined || agentId === AGENT_A),
  };
  const harness: Harness = await startHarness({ keySource: dbBacked });
  try {
    const init = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'contract-test', version: '1.0.0' },
      },
    };
    const own = await (async (): Promise<number> => {
      const transport = new StreamableHTTPClientTransport(
        new URL(`${harness.baseUrl}/mcp/${AGENT_A}`),
        {
          requestInit: {
            headers: { Authorization: 'Bearer bdk_test_token' },
          },
        },
      );
      const client = new Client({ name: 'bdk-contract', version: '1.0.0' });
      await client.connect(transport);
      const listed = await client.listTools();
      assert.ok(listed.tools.length > 0, '库内凭证应能 tools/list');
      await client.close();
      return (transport.sessionId ?? '').length > 0 ? 200 : 0;
    })();
    assert.equal(own, 200, '库内凭证应能建会话并 tools/list');
    const cross = await fetch(`${harness.baseUrl}/mcp/${AGENT_B}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer bdk_test_token',
      },
      body: JSON.stringify(init),
    });
    assert.equal(cross.status, 401, '跨智能体用别人的凭证必须 401');
    const wrong = await fetch(`${harness.baseUrl}/mcp/${AGENT_A}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer bdk_wrong',
      },
      body: JSON.stringify(init),
    });
    assert.equal(wrong.status, 401);
  } finally {
    await harness.close();
  }
});

after(clearAuthEnv);

test('HTTP：initialize 拿 session id → 复用会话调工具 → DELETE 结束', async () => {
  const harness: Harness = await startHarness();
  configureKeys(JSON.stringify({ [AGENT_A]: KEY_A }));
  try {
    const transport = new StreamableHTTPClientTransport(
      new URL(`${harness.baseUrl}/mcp/${AGENT_A}`),
      { requestInit: { headers: { Authorization: `Bearer ${KEY_A}` } } },
    );
    const client = new Client({ name: 'http-contract', version: '1.0.0' });
    const startedAt: number = Date.now();
    await client.connect(transport);
    const handshakeMs: number = Date.now() - startedAt;

    assert.ok((transport.sessionId ?? '').length > 0, '应拿到 Mcp-Session-Id');
    const sessionId: string = transport.sessionId ?? '';
    assert.equal(harness.store.size, 1);

    const listed = await client.listTools();
    assert.equal(listed.tools.length, 6);

    const recall = await client.callTool({
      name: 'memory_recall',
      arguments: { query: '封禁流程' },
    });
    const payload = JSON.parse(
      recall.content?.[0]?.text ?? '{}',
    ) as Record<string, unknown>;
    const items = payload.items as Array<Record<string, unknown>>;
    assert.equal(items.length, 1);
    assert.match(String(items[0].content), /封禁/u);

    await transport.terminateSession();
    // 发 DELETE 后服务端会话应被摘除
    assert.equal(harness.store.size, 0);
    await client.close();
    console.log(
      `MCP HTTP 记录：${harness.baseUrl}/mcp/${AGENT_A} 握手=${handshakeMs}ms ` +
        `session=${sessionId.slice(0, 8)}… 工具=${listed.tools.length} recall=${items.length}`,
    );
  } finally {
    clearAuthEnv();
    await harness.close();
  }
});

test('HTTP：配了 Key 但没带/带错 → 401，且不会建会话', async () => {
  const harness: Harness = await startHarness();
  configureKeys(JSON.stringify({ [AGENT_A]: KEY_A }));
  try {
    for (const headers of [{}, { Authorization: `Bearer ${KEY_WRONG}` }]) {
      const response = await initializeRaw(
        `${harness.baseUrl}/mcp/${AGENT_A}`,
        headers,
      );
      assert.equal(response.status, 401);
      const body = (await response.json()) as {
        error?: { code?: string };
      };
      assert.equal(body.error?.code, 'agent_scope_denied');
    }
    // 多库路径：任何无效 Key 都是 401 invalid_key
    const anyBanks = await initializeRaw(`${harness.baseUrl}/mcp`, {
      Authorization: `Bearer ${KEY_WRONG}`,
    });
    assert.equal(anyBanks.status, 401);
    assert.equal(
      ((await anyBanks.json()) as { error?: { code?: string } }).error?.code,
      'invalid_key',
    );
    assert.equal(harness.store.size, 0);
  } finally {
    clearAuthEnv();
    await harness.close();
  }
});

test('HTTP：未配置 Key → 503（fail-closed）；MCP_REQUIRE_AUTH=false → 免鉴权可用', async () => {
  const harness: Harness = await startHarness();
  configureKeys(undefined);
  try {
    const blocked = await initializeRaw(`${harness.baseUrl}/mcp`, {});
    assert.equal(blocked.status, 503);
    assert.equal(
      ((await blocked.json()) as { error?: { code?: string } }).error?.code,
      'mcp_disabled',
    );
    assert.equal(harness.store.size, 0);

    process.env.MCP_REQUIRE_AUTH = 'false';
    const open = new StreamableHTTPClientTransport(
      new URL(`${harness.baseUrl}/mcp`),
    );
    const client = new Client({ name: 'http-open', version: '1.0.0' });
    await client.connect(open);
    const whoami = await client.callTool({ name: 'memory_whoami', arguments: {} });
    const payload = JSON.parse(
      whoami.content?.[0]?.text ?? '{}',
    ) as Record<string, unknown>;
    assert.equal(payload.mode, 'multi');
    assert.equal(payload.authenticated, false);
    await client.close();
  } finally {
    clearAuthEnv();
    await harness.close();
  }
});

test('HTTP：MCP_ENABLED=false → 404（不是 503）；自检失败 → 503 mcp_unavailable', async () => {
  const harness: Harness = await startHarness();
  configureKeys(JSON.stringify({ [AGENT_A]: KEY_A }));
  try {
    // 关闭时即使 Key 正确也必须 404：与引入 MCP 前的部署行为一致
    process.env.MCP_ENABLED = 'false';
    const off = await initializeRaw(`${harness.baseUrl}/mcp/${AGENT_A}`, {
      Authorization: `Bearer ${KEY_A}`,
    });
    assert.equal(off.status, 404);
    assert.equal(
      ((await off.json()) as { error?: { code?: string } }).error?.code,
      'mcp_disabled',
    );
    delete process.env.MCP_ENABLED;

    // 打开后同一个请求恢复到鉴权链（这里用错 Key 验 401，证明闸门确实只看开关）
    const back = await initializeRaw(`${harness.baseUrl}/mcp/${AGENT_A}`, {
      Authorization: `Bearer ${KEY_WRONG}`,
    });
    assert.equal(back.status, 401);
    assert.equal(harness.store.size, 0);
  } finally {
    clearAuthEnv();
    await harness.close();
  }

  // 启用但 SDK 装配失败：必须 503 并带原因，不得静默 404
  const broken: Harness = await startHarness({
    status: {
      ok: false,
      toolCount: 0,
      message: 'MCP 运行时不可用：模拟 SDK 未安装',
    },
  });
  configureKeys(JSON.stringify({ [AGENT_A]: KEY_A }));
  try {
    const failed = await initializeRaw(`${broken.baseUrl}/mcp`, {
      Authorization: `Bearer ${KEY_A}`,
    });
    assert.equal(failed.status, 503);
    const body = (await failed.json()) as {
      error?: { code?: string; message?: string };
    };
    assert.equal(body.error?.code, 'mcp_unavailable');
    assert.match(String(body.error?.message), /SDK/u);
  } finally {
    clearAuthEnv();
    await broken.close();
  }
});

/** 不用 SDK，直接发一个 initialize，拿真实 HTTP 状态码与错误体 */
async function initializeRaw(
  url: string,
  headers: Record<string, string>,
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'raw-probe', version: '1.0.0' },
      },
    }),
  });
}

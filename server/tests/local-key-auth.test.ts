/**
 * 自部署 Key 鉴权回归（v1.94.2，真实库 + [API_TEST]，跑完自清理）：
 * 控制台签发的 `bdk_` 凭证必须与 `OPENAPI_API_KEYS` 同权——
 * 之前守卫和 MCP 只数 env，签发的凭证在任何通道都用不了（P0）。
 *
 * 覆盖：openapi 守卫放行 / 跨智能体 401 / 错 token 401 / 两份来源并存 /
 * 停用即失效 / MCP 单库与多库同口径 / 无任何 Key 时 503（fail-closed）。
 * 运行：node scripts/run-v123-tests.mjs local-key-auth.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ServiceUnavailableException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import {
  closeTestContext,
  createTestBank,
  createTestContext,
  deleteTestBank,
  type TestContext,
} from './harness';
import { agents, apiKeys } from '../database/schema';
import { ApiKeysService } from '../modules/memory-console/api-keys.service';
import { LocalOpenApiKeyGuard } from '../platform/adapters/local/local-openapi-key.guard';
import { resetKeyBindingsCache } from '../platform/adapters/local/local-openapi-keys';
import { createMcpKeySource } from '../platform/adapters/local/mcp/mcp-key-source';
import { authorizeMcpRequest } from '../platform/adapters/local/mcp/mcp-scope';

/** 控制器只用到 originalUrl 与 authorization 两项，桩出最小形状 */
const fakeContext = (url: string, token?: string): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({
        originalUrl: url,
        headers:
          token === undefined ? {} : { authorization: `Bearer ${token}` },
      }),
    }),
  }) as unknown as ExecutionContext;

const openApiPath = (agentId: string): string =>
  `/openapi/memory/agents/${agentId}/recall`;

const createAgent = async (
  ctx: TestContext,
  bankId: string,
  label: string,
): Promise<string> => {
  const rows = await ctx.db
    .insert(agents)
    .values({
      agentName: `[API_TEST] key-${label}-${ctx.runTag}`,
      agentType: 'test',
      bankId,
      channel: 'B',
      status: 'active',
    })
    .returning({ id: agents.id });
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('测试智能体创建失败');
  return id;
};

const withEnvKeys = (value: string | undefined): void => {
  if (value === undefined) delete process.env.OPENAPI_API_KEYS;
  else process.env.OPENAPI_API_KEYS = value;
  resetKeyBindingsCache();
};

test('签发的 bdk_ 凭证：openapi 守卫与 MCP 都认，归属不符 401', async () => {
  const ctx = await createTestContext();
  const originalEnv: string | undefined = process.env.OPENAPI_API_KEYS;
  const createdKeys: string[] = [];
  const createdBanks: string[] = [];
  try {
    const bankA: string = await createTestBank(ctx, 'key-a');
    const bankB: string = await createTestBank(ctx, 'key-b');
    createdBanks.push(bankA, bankB);
    const agentA: string = await createAgent(ctx, bankA, 'a');
    const agentB: string = await createAgent(ctx, bankB, 'b');

    const issued = await new ApiKeysService(ctx.db).issue(
      agentA,
      '[API_TEST] bdk 凭证',
    );
    createdKeys.push(issued.record.id);
    const token: string = issued.plaintext;
    assert.ok(token.startsWith('bdk_'), '凭证形态是 bdk_ 前缀');

    withEnvKeys(undefined);
    const guard = new LocalOpenApiKeyGuard(ctx.db);

    assert.equal(
      await guard.canActivate(fakeContext(openApiPath(agentA), token)),
      true,
      '库内凭证（无 env）可访问所属智能体的 openapi 路径',
    );
    await assert.rejects(
      guard.canActivate(fakeContext(openApiPath(agentB), token)),
      UnauthorizedException,
      '跨智能体使用别人的 Key 必须 401',
    );
    await assert.rejects(
      guard.canActivate(fakeContext(openApiPath(agentA), 'bdk_not_a_key')),
      UnauthorizedException,
      '有 Key 在管时错误 token 是 401，不是 503',
    );

    const source = createMcpKeySource(ctx.db);
    const singleOwn = await authorizeMcpRequest(
      { token, agentId: agentA },
      source,
    );
    assert.deepEqual(singleOwn, { allowed: true, authMode: 'key' });
    const singleCross = await authorizeMcpRequest(
      { token, agentId: agentB },
      source,
    );
    assert.equal(singleCross.allowed, false);
    assert.equal(singleCross.allowed === false && singleCross.status, 401);
    const singleWrong = await authorizeMcpRequest(
      { token: 'bdk_not_a_key', agentId: agentA },
      source,
    );
    assert.equal(singleWrong.allowed, false);
    assert.equal(singleWrong.allowed === false && singleWrong.status, 401);
    const multiOwn = await authorizeMcpRequest({ token }, source);
    assert.deepEqual(multiOwn, { allowed: true, authMode: 'key' });

    // 两份来源并存：env Key 照旧可用，库内 Key 也仍然可用
    withEnvKeys(JSON.stringify({ [agentB]: 'env-key-b' }));
    assert.equal(
      await guard.canActivate(fakeContext(openApiPath(agentB), 'env-key-b')),
      true,
      'env Key 路径不回归',
    );
    assert.equal(
      await guard.canActivate(fakeContext(openApiPath(agentA), token)),
      true,
      'env 存在时库内 Key 仍可用',
    );
    const envOnMcp = await authorizeMcpRequest(
      { token: 'env-key-b', agentId: agentB },
      source,
    );
    assert.deepEqual(envOnMcp, { allowed: true, authMode: 'key' });

    // 停用后立即失效
    await ctx.db
      .update(apiKeys)
      .set({ status: 'disabled' })
      .where(eq(apiKeys.id, issued.record.id));
    await assert.rejects(
      guard.canActivate(fakeContext(openApiPath(agentA), token)),
      UnauthorizedException,
      '停用的凭证不得再放行',
    );
    const disabled = await authorizeMcpRequest(
      { token, agentId: agentA },
      source,
    );
    assert.equal(disabled.allowed, false);
  } finally {
    withEnvKeys(originalEnv);
    if (createdKeys.length > 0) {
      await ctx.db.delete(apiKeys).where(inArray(apiKeys.id, createdKeys));
    }
    for (const bankId of createdBanks) {
      await deleteTestBank(ctx, bankId);
    }
    await closeTestContext(ctx);
  }
});

test('env 与库内都没有 Key → 503（fail-closed 不变）', async () => {
  const ctx = await createTestContext();
  const originalEnv: string | undefined = process.env.OPENAPI_API_KEYS;
  try {
    const active = await ctx.db
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(eq(apiKeys.status, 'active'))
      .limit(1);
    if (active.length > 0) {
      // 库里有别人的启用凭证时该断言不成立；先保证单测自己清干净
      assert.ok(true, '存在外部启用凭证，跳过 503 断言');
      return;
    }
    withEnvKeys(undefined);
    const guard = new LocalOpenApiKeyGuard(ctx.db);
    await assert.rejects(
      guard.canActivate(fakeContext(openApiPath('0ff4ea69-9011-48af-b7fd-da32e0bde891'), 'bdk_whatever')),
      ServiceUnavailableException,
      '两份来源都没有 Key 时 openapi 通道 503',
    );
    const source = createMcpKeySource(ctx.db);
    assert.equal(await source.count(), 0, '无 env 且无库内凭证时计 0');
    const mcp = await authorizeMcpRequest({ token: 'bdk_whatever' }, source);
    assert.equal(mcp.allowed, false);
    assert.equal(mcp.allowed === false && mcp.status, 503);
  } finally {
    withEnvKeys(originalEnv);
    await closeTestContext(ctx);
  }
});

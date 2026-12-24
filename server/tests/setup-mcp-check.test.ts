import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectMcpEndpoint } from '@server/platform/adapters/local/setup/checks/setup-mcp.check';
import { MCP_TOOL_NAMES } from '@server/platform/adapters/local/mcp/mcp-tools';

/**
 * 体检 `mcp-endpoint` 组（v1.65.0）。
 *
 * 两个必须守住的行为：
 * 1. `MCP_ENABLED=false` → **skip**（不是 fail/warn）：关掉通道的部署不该永远黄；
 * 2. 默认开启 → 真握手成功并回报工具数与耗时（不是只看配置）。
 */

async function withEnv<T>(
  raw: string | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const prev: string | undefined = process.env.MCP_ENABLED;
  if (raw === undefined) {
    delete process.env.MCP_ENABLED;
  } else {
    process.env.MCP_ENABLED = raw;
  }
  try {
    return await run();
  } finally {
    if (prev === undefined) {
      delete process.env.MCP_ENABLED;
    } else {
      process.env.MCP_ENABLED = prev;
    }
  }
}

test('MCP_ENABLED=false → skip，且不可修、不计告警', async () => {
  const result = await withEnv('false', () => collectMcpEndpoint());
  assert.equal(result.status, 'skip');
  assert.deepEqual(result.fixActions, []);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].code, 'mcp_disabled_by_env');
  assert.equal(result.findings[0].severity, 'info');
  assert.equal(result.detail?.enabled, false);
});

test('默认开启 → 真握手 ok，工具数与耗时可用', async () => {
  const result = await withEnv(undefined, () => collectMcpEndpoint());
  assert.equal(result.status, 'ok');
  assert.equal(result.findings[0].code, 'mcp_ready');
  assert.equal(Number(result.detail?.toolCount), MCP_TOOL_NAMES.length);
  assert.equal(Number(result.detail?.expectedToolCount), MCP_TOOL_NAMES.length);
  assert.equal(typeof result.detail?.handshakeMs, 'number');
  const names: string[] = Array.isArray(result.detail?.toolNames)
    ? [...(result.detail?.toolNames as string[])].sort()
    : [];
  assert.deepEqual(names, [...MCP_TOOL_NAMES].sort());
  assert.match(String(result.findings[0].message), /MCP 通道正常：6 个工具/u);
});

/**
 * 自部署 MCP 鉴权与作用域决策单测（纯逻辑，无网络、无 SDK）。
 *
 * 覆盖轮 1 验收里的三条鉴权口径：
 * - 未配置 Key → 503（fail-closed，与 openapi 一致）；
 * - 单库路径用别人的 Key → 401；
 * - `MCP_REQUIRE_AUTH=false` → 纯内网免鉴权放行。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_ID_PATTERN,
  decideMcpAccess,
  readMcpEnabled,
  readMcpRequireAuth,
  type McpAccess,
} from '@server/platform/adapters/local/mcp/mcp-scope';
import {
  matchAnyKey,
  matchKey,
  resetKeyBindingsCache,
} from '@server/platform/adapters/local/local-openapi-keys';

const AGENT_A = '11111111-1111-4111-8111-111111111111';
const AGENT_B = '22222222-2222-4222-8222-222222222222';
const KEY_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const KEY_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

test('MCP_REQUIRE_AUTH：缺省为真，只有显式 false/0/off/no 才关闭', () => {
  assert.equal(readMcpRequireAuth(undefined), true);
  assert.equal(readMcpRequireAuth(''), true);
  assert.equal(readMcpRequireAuth('true'), true);
  assert.equal(readMcpRequireAuth('1'), true);
  assert.equal(readMcpRequireAuth('false'), false);
  assert.equal(readMcpRequireAuth('OFF'), false);
  assert.equal(readMcpRequireAuth('0'), false);
  assert.equal(readMcpRequireAuth('no'), false);
});

test('MCP_ENABLED：缺省开启，只有显式 false/0/off/no 才关闭', () => {
  assert.equal(readMcpEnabled(undefined), true);
  assert.equal(readMcpEnabled(''), true);
  assert.equal(readMcpEnabled('on'), true);
  assert.equal(readMcpEnabled('true'), true);
  assert.equal(readMcpEnabled('false'), false);
  assert.equal(readMcpEnabled('OFF'), false);
  assert.equal(readMcpEnabled('0'), false);
  assert.equal(readMcpEnabled('no'), false);
});

test('agentId 形状：必须是 UUID', () => {
  assert.equal(AGENT_ID_PATTERN.test(AGENT_A), true);
  assert.equal(AGENT_ID_PATTERN.test('not-a-uuid'), false);
});

test('鉴权决策：未配置 Key → 503 mcp_disabled（fail-closed）', () => {
  const denied: McpAccess = decideMcpAccess({
    agentId: AGENT_A,
    requireAuth: true,
    keyCount: 0,
    matched: false,
  });
  assert.equal(denied.allowed, false);
  if (denied.allowed === false) {
    assert.equal(denied.status, 503);
    assert.equal(denied.code, 'mcp_disabled');
    assert.match(denied.message, /OPENAPI_API_KEYS/u);
  }
});

test('鉴权决策：Key 有效但未绑定该 agentId → 401 agent_scope_denied', () => {
  const denied: McpAccess = decideMcpAccess({
    agentId: AGENT_A,
    requireAuth: true,
    keyCount: 1,
    matched: false,
  });
  assert.equal(denied.allowed, false);
  if (denied.allowed === false) {
    assert.equal(denied.status, 401);
    assert.equal(denied.code, 'agent_scope_denied');
  }
});

test('鉴权决策：多库路径 Key 无效 → 401 invalid_key', () => {
  const denied: McpAccess = decideMcpAccess({
    requireAuth: true,
    keyCount: 2,
    matched: false,
  });
  assert.equal(denied.allowed, false);
  if (denied.allowed === false) {
    assert.equal(denied.status, 401);
    assert.equal(denied.code, 'invalid_key');
  }
});

test('鉴权决策：命中绑定 → 放行；免鉴权模式 → 放行且 authMode=open', () => {
  const ok: McpAccess = decideMcpAccess({
    agentId: AGENT_A,
    requireAuth: true,
    keyCount: 1,
    matched: true,
  });
  assert.equal(ok.allowed, true);
  if (ok.allowed === true) assert.equal(ok.authMode, 'key');

  const open: McpAccess = decideMcpAccess({
    agentId: AGENT_A,
    requireAuth: false,
    keyCount: 0,
    matched: false,
  });
  assert.equal(open.allowed, true);
  if (open.allowed === true) assert.equal(open.authMode, 'open');
});

test('鉴权决策：非法 agentId → 400，且优先于 key 判定', () => {
  const bad: McpAccess = decideMcpAccess({
    agentId: 'not-a-uuid',
    requireAuth: false,
    keyCount: 0,
    matched: false,
  });
  assert.equal(bad.allowed, false);
  if (bad.allowed === false) {
    assert.equal(bad.status, 400);
    assert.equal(bad.code, 'invalid_agent_id');
  }
});

test('Key 匹配：matchAnyKey 不校验绑定，matchKey 要求 agentId 一致', () => {
  process.env.OPENAPI_API_KEYS = JSON.stringify({
    [AGENT_A]: KEY_A,
    [AGENT_B]: KEY_B,
  });
  resetKeyBindingsCache();
  try {
    assert.notEqual(matchAnyKey(KEY_A), null);
    assert.notEqual(matchKey(KEY_A, AGENT_A), null);
    // 单库路径用别人的 Key：必须拒绝（这正是验收里的 401 场景）
    assert.equal(matchKey(KEY_A, AGENT_B), null);
    assert.equal(matchKey('wrong-key-xxxxxxxxxxxxxxxx', AGENT_A), null);
    assert.equal(matchAnyKey(''), null);
  } finally {
    delete process.env.OPENAPI_API_KEYS;
    resetKeyBindingsCache();
  }
});

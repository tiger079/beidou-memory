import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMcpConnections,
  slugAgentName,
} from '@shared/mcp-connections';

/**
 * MCP 连接串契约（v1.65.0）。
 *
 * 为什么值得单测：这两个 URL 就是用户会粘进客户端的字符串，
 * 写成 `/mcp/`、`/mcp/multi` 或漏掉 `<agentId>` 都能「看起来正常」但连不上；
 * 页面文件不参与单测编译，所以纯函数放 `shared/`。
 */

const AGENT_A = '11111111-1111-4111-8111-111111111111';

test('单库/多库两条路径与真实路由一致', () => {
  const items = buildMcpConnections({
    agentId: AGENT_A,
    agentName: '防火墙日志分析专家',
    baseUrl: 'http://10.0.0.5:18099/',
    bankId: 'bank-1',
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].url, `http://10.0.0.5:18099/mcp/${AGENT_A}`);
  assert.equal(items[1].url, 'http://10.0.0.5:18099/mcp');
  assert.equal(items[0].requiresBankId, false);
  assert.equal(items[1].requiresBankId, true);
  assert.match(items[0].command, /claude mcp add --transport http memory-11111111 /u);
  assert.match(items[0].command, /--header "Authorization: Bearer <Key>"/u);
  assert.match(items[1].command, /-multi http:\/\/10\.0\.0\.5:18099\/mcp --header/u);
});

test('baseUrl 尾斜杠不会产生 //，agentId 原样进路径', () => {
  const [single] = buildMcpConnections({
    agentId: AGENT_A,
    agentName: 'x',
    baseUrl: 'https://app.example.com///',
  });
  assert.equal(single.url, `https://app.example.com/mcp/${AGENT_A}`);
  assert.doesNotMatch(single.command, /\/\/mcp/u);
});

test('server 名 slug：中文名回退 memory-<id 前 8 位>，超长截断，符号转 -', () => {
  assert.equal(slugAgentName('防火墙日志分析专家', AGENT_A), 'memory-11111111');
  assert.equal(slugAgentName('FW Log Expert', AGENT_A), 'fw-log-expert');
  assert.equal(slugAgentName('  --A/B  ', AGENT_A), 'a-b');
  assert.equal(slugAgentName('a'.repeat(40), AGENT_A).length, 24);
  assert.equal(slugAgentName('', AGENT_A), 'memory-11111111');
});

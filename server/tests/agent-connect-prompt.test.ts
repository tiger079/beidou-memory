import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAgentConnectPrompt } from '@shared/agent-connect-prompt';

const INPUT = {
  baseUrl: 'https://memory.corp.internal/',
  agentId: '6405d9bb-1111-2222-3333-444455556666',
  agentName: '防火墙日志分析专家',
  bankId: 'f58aca23-aaaa-bbbb-cccc-ddddeeeeffff',
  bankName: '防火墙库',
};

test('提示词带上端点与两套 ID，且与所选智能体一致', () => {
  const prompt: string = buildAgentConnectPrompt(INPUT);
  assert.ok(prompt.includes('https://memory.corp.internal/mcp/6405d9bb-1111-2222-3333-444455556666'));
  assert.ok(prompt.includes('https://memory.corp.internal/mcp\n') || prompt.includes('多库 MCP 端点：https://memory.corp.internal/mcp'));
  assert.ok(prompt.includes(INPUT.agentId));
  assert.ok(prompt.includes(INPUT.bankId));
  assert.ok(prompt.includes('防火墙库'));
});

test('baseUrl 尾部斜杠被归一化，不会拼出双斜杠端点', () => {
  const prompt: string = buildAgentConnectPrompt(INPUT);
  assert.ok(!prompt.includes('memory.corp.internal//mcp'));
  assert.ok(prompt.includes('"https://memory.corp.internal/mcp/'));
});

test('提示词不含任何凭证明文（构造器不接收 key）', () => {
  const prompt: string = buildAgentConnectPrompt(INPUT);
  assert.ok(!/\bbdk_[A-Za-z0-9]/u.test(prompt), '不得出现 bdk_ 凭证');
  assert.ok(!prompt.includes('Bearer bdk'));
  assert.ok(prompt.includes('Bearer <凭证>'), '只保留占位符');
});

test('提示词包含验证动线与长期守则', () => {
  const prompt: string = buildAgentConnectPrompt(INPUT);
  ['memory_whoami', 'memory_banks', 'memory_recall', 'memory_retain', 'memory_retain_status'].forEach(
    (tool: string) => {
      assert.ok(prompt.includes(tool), `缺少工具 ${tool}`);
    }
  );
  assert.ok(prompt.includes('接入自检'));
  assert.ok(prompt.includes('先 `memory_recall` 再答'));
  assert.ok(prompt.includes('connect-with-agent.md'));
});

test('claude mcp add 命令可直接粘贴（含 header 占位）', () => {
  const prompt: string = buildAgentConnectPrompt(INPUT);
  assert.ok(
    prompt.includes(
      'claude mcp add --transport http beidou-memory "https://memory.corp.internal/mcp/6405d9bb-1111-2222-3333-444455556666" --header "Authorization: Bearer <凭证>"'
    )
  );
});

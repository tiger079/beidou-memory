import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSync, type ValidationError } from 'class-validator';
import { CreateAgentDto, UpdateAgentDto } from '@server/modules/memory-console/dto/agent.dto';
import { buildChannelGuide } from '@server/modules/memory-console/agent-channel-guide';
import { toChannel } from '@server/modules/memory-console/serialize.util';

const AGENT_ID = '6405d9bb-1111-4222-8333-444455556666';
const BANK_ID = 'f58aca23-aaaa-4bbb-8ccc-ddddeeeeffff';

const channelErrorsOf = (errors: ValidationError[]): number =>
  errors.filter((error: ValidationError) => error.property === 'channel')
    .length;

test('创建与更新 DTO 都接受 channel=D（@IsIn 引用 AGENT_CHANNELS）', () => {
  const createDto = new CreateAgentDto();
  createDto.agentName = '通道 D 智能体';
  createDto.agentType = 'other';
  createDto.channel = 'D';
  assert.equal(channelErrorsOf(validateSync(createDto)), 0);

  const updateDto = new UpdateAgentDto();
  updateDto.channel = 'D';
  assert.equal(channelErrorsOf(validateSync(updateDto)), 0);

  const badDto = new CreateAgentDto();
  badDto.agentName = '非法通道智能体';
  badDto.agentType = 'other';
  const rawChannel: string = 'X';
  badDto.channel = rawChannel as 'A' | 'B' | 'C' | 'D';
  assert.equal(channelErrorsOf(validateSync(badDto)), 1);
});

test('toChannel 放行 D，未知值仍回落 B', () => {
  assert.equal(toChannel('D'), 'D');
  assert.equal(toChannel('X'), 'B');
});

test('通道 D 接入卡含单库/多库两条命令与关键占位', () => {
  const guide = buildChannelGuide({
    channel: 'D',
    agentId: AGENT_ID,
    bankId: BANK_ID,
    runtime: 'local',
  });
  for (const fragment of [
    `https://<应用域名>/mcp/${AGENT_ID}`,
    'https://<应用域名>/mcp',
    'claude mcp add --transport http',
    '--header "Authorization: Bearer <Key>"',
    'https://<应用域名>',
    'memory_banks',
    'memory_retain_status',
    'bankId',
  ]) {
    assert.equal(guide.includes(fragment), true, `通道 D 文案缺少：${fragment}`);
  }
});

test('通道 C 文案搬家后仍含 retain 路径', () => {
  const guide = buildChannelGuide({
    channel: 'C',
    agentId: AGENT_ID,
    bankId: BANK_ID,
    runtime: 'hosted',
  });
  assert.equal(
    guide.includes(`/openapi/memory/agents/${AGENT_ID}/retain`),
    true,
  );
});

test('Key 申领文案按形态分支：自部署不提托管控制台', () => {
  const local = buildChannelGuide({
    channel: 'C',
    agentId: AGENT_ID,
    bankId: BANK_ID,
    runtime: 'local',
  });
  assert.equal(local.includes('OPENAPI_API_KEYS'), true);
  assert.equal(local.includes(`{"${AGENT_ID}":"<key>"}`), true);
  assert.equal(local.includes('deploy/docker/.env'), true);
  assert.equal(
    local.includes('托管控制台'),
    false,
    '自部署文案不得出现托管入口',
  );
});

test('Key 申领文案按形态分支：托管保留原文案', () => {
  const hosted = buildChannelGuide({
    channel: 'C',
    agentId: AGENT_ID,
    bankId: BANK_ID,
    runtime: 'hosted',
  });
  assert.equal(hosted.includes('控制台「开放 API Key」'), true);
  assert.equal(hosted.includes('OPENAPI_API_KEYS'), false);
});

test('通道 D 在自部署形态下也给出 OPENAPI_API_KEYS 口径', () => {
  const guide = buildChannelGuide({
    channel: 'D',
    agentId: AGENT_ID,
    bankId: BANK_ID,
    runtime: 'local',
  });
  assert.equal(guide.includes('OPENAPI_API_KEYS'), true);
  assert.equal(guide.includes('托管平台'), false);
});

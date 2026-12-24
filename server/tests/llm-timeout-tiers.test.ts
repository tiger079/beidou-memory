import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LONG_TIMEOUT_MS,
  DEFAULT_SHORT_TIMEOUT_MS,
  LONG_RUNNING_INSTANCES,
  TRANSPORT_HEADROOM_MS,
  llmTimeoutMsFor,
  llmTransportTimeoutMs,
  readLlmTimeoutConfig,
  readLlmTimeoutProfile,
} from '@server/modules/ai-providers/llm-timeout';
import { LlmOutputTruncatedError } from '@server/modules/ai-providers/ai-providers.types';

/**
 * 超时分档与截断错误的纯函数单测。
 * 依据：慢端点实测 ~18 tok/s，120s 只够 ~2100 token；长文提取必须给足生成时间，
 * 而分类/去重/重排输出小，长超时只会拖长失败反馈。
 */

function envReader(overrides: Record<string, number>) {
  return (name: string, fallback: number): number =>
    overrides[name] ?? fallback;
}

test('长任务集合覆盖提取/整合/反思/分诊，不含短任务', () => {
  for (const id of [
    'beidou_extract_1',
    'beidou_integrate_1',
    'beidou_reflect_1',
    'beidou_revise_1',
    'beidou_triage_1',
    'beidou_contradict_1',
    'beidou_mental_model_1',
    'beidou_skill_extract_1',
    'beidou_skill_merge_1',
    'beidou_skill_repair_1',
  ]) {
    assert.equal(LONG_RUNNING_INSTANCES.has(id), true, `${id} 应为长任务`);
  }
  for (const id of [
    'beidou_rerank_1',
    'beidou_dedup_1',
    'beidou_skill_classify_1',
  ]) {
    assert.equal(LONG_RUNNING_INSTANCES.has(id), false, `${id} 应为短任务`);
  }
});

test('缺省两档：长 300s / 短 120s（短档不收紧，避免造成新的超时）', () => {
  const config = readLlmTimeoutConfig(envReader({}));
  assert.equal(config.longMs, DEFAULT_LONG_TIMEOUT_MS);
  assert.equal(config.shortMs, DEFAULT_SHORT_TIMEOUT_MS);
  assert.equal(llmTimeoutMsFor('beidou_extract_1', config, 'openai-compat'), 300000);
  assert.equal(llmTimeoutMsFor('beidou_rerank_1', config, 'openai-compat'), 120000);
});

test('旧变量 LLM_CALL_TIMEOUT_MS 作为两档下限（向后兼容）', () => {
  const config = readLlmTimeoutConfig(envReader({ LLM_CALL_TIMEOUT_MS: 600000 }));
  assert.equal(config.longMs, 600000);
  assert.equal(config.shortMs, 600000);
  // 显式调小旧变量不得把分档压回 120s 以下
  const small = readLlmTimeoutConfig(envReader({ LLM_CALL_TIMEOUT_MS: 30000 }));
  assert.equal(small.longMs, DEFAULT_LONG_TIMEOUT_MS);
  assert.equal(small.shortMs, DEFAULT_SHORT_TIMEOUT_MS);
});

test('分档变量优先于旧变量与缺省', () => {
  const config = readLlmTimeoutConfig(
    envReader({
      LLM_CALL_TIMEOUT_MS: 600000,
      LLM_CALL_TIMEOUT_LONG_MS: 480000,
      LLM_CALL_TIMEOUT_SHORT_MS: 45000,
    }),
  );
  assert.equal(llmTimeoutMsFor('beidou_integrate_1', config, 'openai-compat'), 480000);
  assert.equal(llmTimeoutMsFor('beidou_dedup_1', config, 'openai-compat'), 45000);
});

test('缺省 profile=legacy：托管保持单一 120s，openai-compat 仍分档', () => {
  const config = readLlmTimeoutConfig(envReader({}));
  const legacy = readLlmTimeoutProfile(() => undefined);
  assert.equal(legacy, 'legacy');
  // 托管：长任务也是 120s（v1.56 线上行为，逐字不变）
  assert.equal(
    llmTimeoutMsFor('beidou_extract_1', config, 'hosted', legacy),
    120000,
  );
  // 自部署：长任务 300s（本轮想要的修复，不受 legacy 影响）
  assert.equal(
    llmTimeoutMsFor('beidou_extract_1', config, 'openai-compat', legacy),
    300000,
  );
  // 旧变量仍可把托管超时整体放宽
  const raised = readLlmTimeoutConfig(envReader({ LLM_CALL_TIMEOUT_MS: 600000 }));
  assert.equal(
    llmTimeoutMsFor('beidou_extract_1', raised, 'hosted', legacy),
    600000,
  );
});

test('LLM_TIMEOUT_PROFILE=tiered 才让托管也放宽到 300s（显式选择）', () => {
  const config = readLlmTimeoutConfig(envReader({}));
  const tiered = readLlmTimeoutProfile(() => 'tiered');
  assert.equal(tiered, 'tiered');
  assert.equal(
    llmTimeoutMsFor('beidou_extract_1', config, 'hosted', tiered),
    300000,
  );
  assert.equal(
    llmTimeoutMsFor('beidou_rerank_1', config, 'hosted', tiered),
    120000,
  );
});

test('profile 缺失/非法值一律按 legacy 处理（不静默放宽托管超时）', () => {
  for (const raw of [undefined, '', '  ', 'nonsense', 'legacy']) {
    assert.equal(readLlmTimeoutProfile(() => raw), 'legacy', String(raw));
  }
  assert.equal(readLlmTimeoutProfile(() => 'TIERED'), 'tiered');
});

test('传输层超时永远不短于逻辑超时（否则 axios 先断，分级失效）', () => {
  process.env.LLM_CALL_TIMEOUT_LONG_MS = '300000';
  process.env.LLM_CALL_TIMEOUT_SHORT_MS = '120000';
  try {
    // 旧配置 LLM_TIMEOUT_MS=120s 不能让长任务在 120s 被 axios 断
    assert.equal(
      llmTransportTimeoutMs('beidou_extract_1', 120000, 'openai-compat'),
      300000 + TRANSPORT_HEADROOM_MS,
    );
    // 短任务按 120s + 余量
    assert.equal(
      llmTransportTimeoutMs('beidou_rerank_1', 120000, 'openai-compat'),
      120000 + TRANSPORT_HEADROOM_MS,
    );
    // 显式配置更长时取配置值
    assert.equal(
      llmTransportTimeoutMs('beidou_rerank_1', 600000, 'openai-compat'),
      600000,
    );
  } finally {
    delete process.env.LLM_CALL_TIMEOUT_LONG_MS;
    delete process.env.LLM_CALL_TIMEOUT_SHORT_MS;
  }
});

test('截断错误携带实例与字符数，且可与普通错误区分', () => {
  const error = new LlmOutputTruncatedError('beidou_extract_1', 1234);
  assert.equal(error.name, 'LlmOutputTruncatedError');
  assert.equal(error.instanceId, 'beidou_extract_1');
  assert.equal(error.contentChars, 1234);
  assert.match(error.message, /finish_reason=length/);
  assert.equal(error instanceof Error, true);
});

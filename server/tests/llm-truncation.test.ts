import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertNotTruncated,
  jsonCharsOf,
  llmOutcomeData,
  readFinishReason,
} from '@server/modules/ai-providers/llm-truncation';
import { LlmOutputTruncatedError } from '@server/modules/ai-providers/ai-providers.types';

/**
 * 截断识别是**共享层**契约（v1.57.3）：provider 通道要报 finishReason，
 * 否则「输出被 max_tokens 截断 → 残缺 JSON → 当解析失败静默降级」会静默发生。
 */

test('readFinishReason 兼容两种键名，非法值一律 undefined', () => {
  assert.equal(readFinishReason({ finish_reason: 'length' }), 'length');
  assert.equal(readFinishReason({ finishReason: 'stop' }), 'stop');
  assert.equal(readFinishReason({ finish_reason: '' }), undefined);
  assert.equal(readFinishReason({ finish_reason: 123 }), undefined);
  assert.equal(readFinishReason({}), undefined);
  assert.equal(readFinishReason(null), undefined);
});

test('assertNotTruncated 只对 length 抛截断错误，stop/undefined 放行', () => {
  assert.throws(
    () => assertNotTruncated('beidou_extract_1', 'length', 900),
    (error: unknown) => error instanceof LlmOutputTruncatedError,
  );
  assert.doesNotThrow(() => assertNotTruncated('beidou_extract_1', 'stop', 10));
  // 端点不透传时不能自行判成截断（也不假装正常，见下条）
  assert.doesNotThrow(() =>
    assertNotTruncated('beidou_extract_1', undefined, 10),
  );
});

test('OpenAI 兼容 provider 接入共享截断判定', () => {
  const rel: string = 'server/modules/ai-providers/openai-compat-llm.provider.ts';
  const content: string = readFileSync(join(process.cwd(), rel), 'utf8');
  assert.equal(content.includes("from './llm-truncation'"), true, rel);
  assert.equal(content.includes('assertNotTruncated('), true, rel);
  assert.equal(content.includes('finishReason'), true, rel);
});

test('llmOutcomeData 只取业务 JSON，缺字段/非法形状退化为空对象', () => {
  assert.deepEqual(llmOutcomeData({ data: { a: 1 } }), { a: 1 });
  assert.deepEqual(llmOutcomeData({}), {});
  assert.deepEqual(llmOutcomeData(null), {});
  assert.deepEqual(llmOutcomeData({ data: 'x' as unknown }), {});
});

test('jsonCharsOf 对循环引用不抛（只用于报截断体积）', () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.equal(jsonCharsOf(circular), 0);
  assert.equal(jsonCharsOf({ a: 'x' }), 9);
});

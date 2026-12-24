/**
 * v1.36.0 输出超长二分单测：切分边界、结果合并、二分递归降级与恢复路径。
 * 纯函数测试（mock aiService），不依赖数据库。
 * 运行：node scripts/run-v123-tests.mjs output-bisect.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  splitChunkInHalf,
  mergeExtracted,
  extractChunkWithBisect,
  type ChunkExtractionDeps,
} from '../modules/memory/retain/degraded-path';
import type { ExtractedMemory } from '../modules/memory/ai.service';

const EMPTY: ExtractedMemory = {
  facts: [],
  experiences: [],
  entities: [],
  relations: [],
  occurredAt: '',
};

function extractionOf(
  factContent: string,
  occurredAt = '',
): ExtractedMemory {
  return {
    facts: [
      {
        content: factContent,
        occurredAt,
        occurredEnd: '',
        entities: [],
        datePrecision: 'day',
        causedBy: [],
        speaker: '',
      },
    ],
    experiences: [],
    entities: [],
    relations: [],
    occurredAt,
  };
}

function depsOf(
  extractImpl: (text: string) => Promise<ExtractedMemory>,
): ChunkExtractionDeps {
  return {
    aiService: { extract: extractImpl } as never,
    logger: {
      warn: () => undefined,
      error: () => undefined,
      log: () => undefined,
    } as never,
  };
}

test('splitChunkInHalf 优先在中点附近的句子边界切分', () => {
  const leftPart = '甲'.repeat(180);
  const rightPart = '乙'.repeat(180);
  const text = `${leftPart}。${rightPart}`;
  const [a, b] = splitChunkInHalf(text);
  assert.equal(a, `${leftPart}。`);
  assert.equal(b, rightPart);
});

test('splitChunkInHalf 无边界时按中点硬切且两半非空', () => {
  const text = 'x'.repeat(601);
  const [a, b] = splitChunkInHalf(text);
  assert.equal(a.length, 300);
  assert.equal(b.length, 301);
  assert.equal(a + b, text);
});

test('mergeExtracted 按 content 与三元组去重并取首个非空发生时间', () => {
  const a = extractionOf('事实一', '2026-01-01');
  const b = extractionOf('事实一');
  b.facts.push({
    content: '事实二',
    occurredAt: '',
    occurredEnd: '',
    entities: [],
    datePrecision: 'day',
    causedBy: [],
    speaker: '',
  });
  b.relations.push({ src: 'A', dst: 'B', relation: '依赖' });
  const aRel = { src: 'A', dst: 'B', relation: '依赖' };
  a.relations.push(aRel);
  const merged = mergeExtracted(a, b);
  assert.notEqual(merged, null);
  assert.equal(merged?.facts.length, 2);
  assert.equal(merged?.relations.length, 1);
  assert.equal(merged?.occurredAt, '2026-01-01');
  assert.equal(mergeExtracted(null, null), null);
  assert.equal(mergeExtracted(null, a), a);
});

test('extractChunkWithBisect 首次成功不触发二分', async () => {
  let calls = 0;
  const deps = depsOf(async (text: string) => {
    calls += 1;
    return extractionOf(text.slice(0, 10));
  });
  const outcome = await extractChunkWithBisect(deps, '内容'.repeat(200), {
    skepticism: 50,
    literalism: 50,
    empathy: 50,
  } as never);
  assert.equal(calls, 1);
  assert.notEqual(outcome.result, null);
  assert.equal(outcome.degradedTexts.length, 0);
});

test('extractChunkWithBisect 首次失败二分后成功则合并结果', async () => {
  let calls = 0;
  const deps = depsOf(async (text: string) => {
    calls += 1;
    if (calls === 1) throw new Error('模拟输出超长截断');
    return extractionOf(`事实-${text.slice(0, 4)}`);
  });
  const text = `段落一${'甲'.repeat(300)}。段落二${'乙'.repeat(300)}`;
  const outcome = await extractChunkWithBisect(deps, text, {} as never);
  assert.equal(calls, 3);
  assert.notEqual(outcome.result, null);
  assert.equal(outcome.result?.facts.length, 2);
  assert.equal(outcome.degradedTexts.length, 0);
});

test('extractChunkWithBisect 二分到底仍失败则子块全部降级且拼回原文', async () => {
  const deps = depsOf(async () => {
    throw new Error('持续失败');
  });
  const text = `段落一${'甲'.repeat(400)}。段落二${'乙'.repeat(400)}`;
  const outcome = await extractChunkWithBisect(deps, text, {} as never);
  assert.equal(outcome.result, null);
  assert.ok(outcome.degradedTexts.length >= 2);
  assert.equal(outcome.degradedTexts.join(''), text);
  assert.notEqual(outcome.lastError, null);
});

test('extractChunkWithBisect 短块失败直接降级不二分', async () => {
  let calls = 0;
  const deps = depsOf(async () => {
    calls += 1;
    throw new Error('失败');
  });
  const text = '短文本'.repeat(30);
  const outcome = await extractChunkWithBisect(deps, text, {} as never);
  assert.equal(calls, 1);
  assert.equal(outcome.result, null);
  assert.deepEqual(outcome.degradedTexts, [text]);
});

test('EMPTY 提取结构与 ExtractedMemory 兼容', () => {
  assert.equal(mergeExtracted(EMPTY, EMPTY)?.facts.length, 0);
});

/**
 * v1.51.0 三项可靠性修复的纯函数单测（无 DB）：
 * ① 平台计费限流识别（此前被静默混入普通失败）
 * ② token 预算截断标志失真（条数上限与保底超预算此前都不置位）
 * ③ graph 超时降级包装的降级标记
 * 全部为纯逻辑，不触库、不调 LLM。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isPlatformRateLimited,
  RATE_LIMITED_DETAIL_PREFIX,
} from '../modules/memory/ai.service';
import { applyTokenBudget, ITEM_LIMIT } from '../modules/memory/recall/post-process';
import { mapLimit } from '../common/utils/map-limit';
import type { RrfEntry } from '@shared/api.interface';

function entryOf(id: string, content: string, score = 1): RrfEntry {
  return { id, network: 'world_fact', content, score, channels: ['keyword'] };
}

// ── ① 平台计费限流识别 ─────────────────────────────

test('限流识别：直接错误码 k_ec_cap_006', () => {
  const error: Record<string, unknown> = { code: 'k_ec_cap_006' };
  assert.equal(isPlatformRateLimited(error), true);
});

test('限流识别：语义码 RATE_LIMIT_EXCEEDED', () => {
  const error: Record<string, unknown> = { code: 'RATE_LIMIT_EXCEEDED' };
  assert.equal(isPlatformRateLimited(error), true);
});

test('限流识别：带 rateLimitCode 字段', () => {
  const error: Record<string, unknown> = {
    code: 'k_ec_cap_006',
    rateLimitCode: 'quota_exceeded',
    rateLimitMessage: '今日额度已用尽',
  };
  assert.equal(isPlatformRateLimited(error), true);
});

test('限流识别：沿 cause 链查找（嵌套两层）', () => {
  const root: Record<string, unknown> = { code: 'k_ec_cap_006' };
  const middle: Record<string, unknown> = {
    message: 'plugin call failed',
    cause: root,
  };
  const top: Record<string, unknown> = {
    message: 'LLM 调用失败',
    cause: middle,
  };
  assert.equal(isPlatformRateLimited(top), true);
});

test('限流识别：消息体内含错误码也算', () => {
  assert.equal(isPlatformRateLimited(new Error('k_ec_cap_006 触发')), true);
});

test('限流识别：普通错误不误判', () => {
  assert.equal(isPlatformRateLimited(new Error('响应缺少内容')), false);
  assert.equal(isPlatformRateLimited(null), false);
  assert.equal(isPlatformRateLimited(undefined), false);
  assert.equal(isPlatformRateLimited('some string'), false);
  assert.equal(isPlatformRateLimited({ code: 'EXECUTION_ERROR' }), false);
});

test('限流标记前缀固定，供 /ops 按前缀计数', () => {
  assert.equal(RATE_LIMITED_DETAIL_PREFIX, '[RATE_LIMITED]');
});

// ── ② token 预算截断标志 ───────────────────────────

test('截断：预算充足且未达条数上限 → 全保留、无任何截断标记', () => {
  const ordered: RrfEntry[] = [
    entryOf('a', '内容一'),
    entryOf('b', '内容二'),
  ];
  const result = applyTokenBudget(ordered, 1000);
  assert.equal(result.kept.length, 2);
  assert.equal(result.truncated, false);
  assert.equal(result.itemLimitHit, false);
  assert.equal(result.budgetExceeded, false);
});

test('截断：预算不足跳过部分条目 → break 后低位条目不再补进、skippedByBudget 计数', () => {
  const ordered: RrfEntry[] = [
    entryOf('a', '内容一'),
    entryOf('b', '内容二'),
    entryOf('c', '内容三'),
  ];
  const firstCost: number = Math.ceil('内容一'.length / 2);
  const result = applyTokenBudget(ordered, firstCost);
  assert.equal(result.kept.length, 1);
  assert.equal(result.kept[0].id, 'a');
  assert.equal(result.truncated, true);
  assert.equal(result.itemLimitHit, false);
  assert.equal(result.budgetExceeded, false);
  assert.equal(result.clipped, false);
  assert.equal(result.skippedByBudget, 2);
});

test('截断：高位贵条目放不下也不跳过它去捡低位短条目（排名不被降序打乱）', () => {
  const long: string = '长'.repeat(100);
  const ordered: RrfEntry[] = [
    entryOf('big', long),
    entryOf('small', '短'),
  ];
  // 预算 20 tokens = 40 字符：big 放不下，small 放得下
  const result = applyTokenBudget(ordered, 20);
  // 保底只给排名第一的 big（裁剪后），而不是丢掉 big 只返回 small
  assert.equal(result.kept.length, 1);
  assert.equal(result.kept[0].id, 'big');
  assert.equal(result.clipped, true);
  assert.ok(result.usedTokens <= 20);
});

test('截断：条数达上限 → itemLimitHit 置位、truncated 不置位、skippedByBudget 为 0', () => {
  const ordered: RrfEntry[] = Array.from({ length: 10 }, (_, i) =>
    entryOf(`id${i}`, '短内容'),
  );
  const result = applyTokenBudget(ordered, 100000);
  assert.equal(result.kept.length, ITEM_LIMIT);
  assert.equal(result.itemLimitHit, true);
  assert.equal(result.budgetExceeded, false);
  assert.equal(result.skippedByBudget, 0);
});

test('截断：一条都放不下时保底首条按预算裁剪正文，budgetExceeded 不再置位', () => {
  const ordered: RrfEntry[] = [entryOf('a', '这是一条明显超过预算的长内容'.repeat(5))];
  const result = applyTokenBudget(ordered, 12);
  assert.equal(result.kept.length, 1);
  assert.equal(result.truncated, true);
  assert.equal(result.clipped, true);
  assert.equal(result.budgetExceeded, false);
  assert.ok(result.usedTokens <= 12);
  assert.ok(result.kept[0].content.endsWith('…'));
  assert.ok(result.kept[0].content.length < ordered[0].content.length);
});

test('截断：预算小到无法裁剪出有意义正文 → 整条保底并标记 budgetExceeded', () => {
  const ordered: RrfEntry[] = [entryOf('a', '这是一条明显超过预算的长内容')];
  const result = applyTokenBudget(ordered, 2);
  assert.equal(result.kept.length, 1);
  assert.equal(result.clipped, false);
  assert.equal(result.budgetExceeded, true);
  assert.ok(result.usedTokens > 2);
});

test('截断：保底首条恰好不超预算 → budgetExceeded 不置位', () => {
  const ordered: RrfEntry[] = [entryOf('a', '内容一')];
  const exactCost: number = Math.ceil('内容一'.length / 2);
  const result = applyTokenBudget(ordered, exactCost);
  assert.equal(result.kept.length, 1);
  assert.equal(result.budgetExceeded, false);
});

test('截断：空候选 → 全部标记为假、不保底', () => {
  const result = applyTokenBudget([], 100);
  assert.equal(result.kept.length, 0);
  assert.equal(result.truncated, false);
  assert.equal(result.itemLimitHit, false);
  assert.equal(result.budgetExceeded, false);
  assert.equal(result.clipped, false);
  assert.equal(result.skippedByBudget, 0);
});

// ── ③ 有界并发与分块提取等价性 ────────────────────

test('mapLimit：结果按入参顺序返回，不随完成顺序漂移', async () => {
  // 先入参的慢、后入参的快，仍必须按原序返回
  const delays: number[] = [30, 1, 15, 1];
  const out: number[] = await mapLimit(
    delays,
    2,
    async (ms: number): Promise<number> => {
      await new Promise<void>((resolve) => setTimeout(resolve, ms));
      return ms;
    },
  );
  assert.deepEqual(out, delays);
});

test('mapLimit：并发度受限，不超上限', async () => {
  let running = 0;
  let peak = 0;
  await mapLimit(Array.from({ length: 8 }, (_, i) => i), 2, async (): Promise<void> => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
    running -= 1;
  });
  assert.ok(peak <= 2, `峰值并发 ${peak} 超过上限 2`);
});

test('mapLimit：空数组返回空、限并发小于 1 时按 1 执行', async () => {
  assert.deepEqual(await mapLimit([], 3, async (x: number) => x), []);
  const out: number[] = await mapLimit([1, 2], 0, async (x: number) => x);
  assert.deepEqual(out, [1, 2]);
});

test('mapLimit：任一任务抛错则整体抛出', async () => {
  await assert.rejects(
    mapLimit([1, 2, 3], 2, async (x: number): Promise<number> => {
      if (x === 2) throw new Error('boom');
      return x;
    }),
    /boom/u,
  );
});

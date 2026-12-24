/**
 * v1.37.2 单测：dedup 吸收对豁免——LLM 把「事实+吸收它的观察」判重时双侧保留，
 * 真重复（无吸收关系）不受影响；loadAbsorptionPairs 只返回候选窗内的真实吸收对。
 * 纯函数部分不依赖数据库；查询部分建 [API_TEST] 测试库，跑完级联清理。
 * 运行：node scripts/run-v123-tests.mjs dedup-absorption.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { observations, worldFacts } from '../database/schema';
import {
  applyAbsorptionExemption,
  dedupEntries,
} from '../modules/memory/recall/post-process';
import {
  loadAbsorptionPairs,
  type AbsorptionPair,
} from '../modules/memory/skill-source.shared';
import type { RrfEntry } from '@shared/api.interface';
import {
  createTestContext,
  closeTestContext,
  createTestBank,
  deleteTestBank,
  type TestContext,
} from './harness';

function entryOf(
  id: string,
  network: RrfEntry['network'],
  content: string,
): RrfEntry {
  return { id, network, content, score: 1, channels: [] };
}

const noopLogger = {
  log: () => undefined,
  warn: () => undefined,
} as never;

test('豁免：drop 命中吸收对任一侧时双侧保留', () => {
  const factId = randomUUID();
  const obsId = randomUUID();
  const otherId = randomUUID();
  const pairs: AbsorptionPair[] = [{ obsId, factId }];

  const dropFact = applyAbsorptionExemption(
    new Set([factId, otherId]),
    pairs,
  );
  assert.equal(dropFact.has(factId), false);
  assert.equal(dropFact.has(otherId), true);

  const dropObs = applyAbsorptionExemption(new Set([obsId]), pairs);
  assert.equal(dropObs.size, 0);

  const dropBoth = applyAbsorptionExemption(new Set([obsId, factId]), pairs);
  assert.equal(dropBoth.size, 0);
});

test('豁免不波及无关条目：无吸收关系的重复照删', () => {
  const a = randomUUID();
  const b = randomUUID();
  const pairs: AbsorptionPair[] = [
    { obsId: randomUUID(), factId: randomUUID() },
  ];
  const drop = applyAbsorptionExemption(new Set([b]), pairs);
  assert.equal(drop.has(b), true);
  assert.equal(drop.size, 1);

  const noPairs = applyAbsorptionExemption(new Set([a, b]), []);
  assert.equal(noPairs.size, 2);
});

test('dedupEntries 集成：吸收对保留、真重复剔除、全删兜底不变', async () => {
  const factId = randomUUID();
  const obsId = randomUUID();
  const dupId = randomUUID();
  const ordered: RrfEntry[] = [
    entryOf(obsId, 'observation', '归纳：项目 X 是安卓容器运行时'),
    entryOf(factId, 'world_fact', '项目 X 是安卓 LXC 容器运行时，135 stars'),
    entryOf(dupId, 'world_fact', '项目 X 是安卓 LXC 容器运行时，135 stars'),
  ];
  const pairs: AbsorptionPair[] = [{ obsId, factId }];
  const kept = await dedupEntries(
    ordered,
    async () => [factId, dupId],
    noopLogger,
    pairs,
  );
  const ids = kept.map((e: RrfEntry) => e.id);
  assert.deepEqual(ids, [obsId, factId]);

  const allDropped = await dedupEntries(
    ordered,
    async () => [obsId, factId, dupId],
    noopLogger,
    pairs,
  );
  assert.deepEqual(
    allDropped.map((e: RrfEntry) => e.id),
    [obsId, factId],
  );

  const noExemptAllDropped = await dedupEntries(
    ordered,
    async () => [obsId, factId, dupId],
    noopLogger,
    [],
  );
  assert.deepEqual(
    noExemptAllDropped.map((e: RrfEntry) => e.id),
    [obsId, factId, dupId],
  );
});

test('loadAbsorptionPairs 只返回候选窗内的真实吸收对', async () => {
  const ctx: TestContext = await createTestContext();
  const bankId: string = await createTestBank(ctx, 'dedup-absorption');
  try {
    const factRows = await ctx.db
      .insert(worldFacts)
      .values({
        bankId,
        content: `[API_TEST]吸收源事实-${ctx.runTag}`,
        source: 'dedup-absorption-test',
      })
      .returning({ id: worldFacts.id });
    const factId: string = factRows[0].id;
    const outsideFactId = randomUUID();
    const obsRows = await ctx.db
      .insert(observations)
      .values({
        bankId,
        statement: `[API_TEST]吸收观察-${ctx.runTag}`,
        sourceIds: [factId, outsideFactId] as string[],
      })
      .returning({ id: observations.id });
    const obsId: string = obsRows[0].id;

    const inWindow = await loadAbsorptionPairs(
      ctx.db as never,
      [bankId],
      [obsId, factId],
    );
    assert.deepEqual(inWindow, [{ obsId, factId }]);

    const obsOutsideWindow = await loadAbsorptionPairs(
      ctx.db as never,
      [bankId],
      [factId],
    );
    assert.deepEqual(obsOutsideWindow, []);

    const empty = await loadAbsorptionPairs(ctx.db as never, [bankId], []);
    assert.deepEqual(empty, []);
  } finally {
    await deleteTestBank(ctx, bankId);
    await closeTestContext(ctx);
  }
});

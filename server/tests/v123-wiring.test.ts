/**
 * v1.23.0 接线单测：无 jest/vitest 设施，用 node:test（Node 22 内置）+
 * 平台 DrizzleDatabaseManager 直连真实库，跑完级联清理测试库。
 * 运行：npm run test:v123（swc 编译到 tmp/v123-tests 后 node --test）。
 */
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { eq } from 'drizzle-orm';
import { LinkIncrementalService } from '../modules/memory/link-incremental.service';
import {
  captureAndDeleteLinks,
  capturePreimage,
} from '../modules/memory/memory-archive.shared';
import {
  appendModelHistory,
  HISTORY_LIMIT,
} from '../modules/memory/mental-model-history';
import { ConsolidationViewService } from '../modules/memory-console/consolidation-view.service';
import {
  invalidatedMemoryUnits,
  memoryLinks,
  worldFacts,
} from '../database/schema';
import {
  createTestContext,
  closeTestContext,
  createTestBank,
  deleteTestBank,
  insertTestFact,
  countCausalEdges,
  type TestContext,
} from './harness';

let ctx: TestContext;
const bankIds: string[] = [];

before(async () => {
  ctx = await createTestContext();
});

after(async () => {
  for (const bankId of bankIds) {
    await deleteTestBank(ctx, bankId);
  }
  await closeTestContext(ctx);
});

const newBank = async (label: string): Promise<string> => {
  const id = await createTestBank(ctx, label);
  bankIds.push(id);
  return id;
};

const OCCURRED = '2026-11-20T08:00:00.000Z';

test('caused_by 重复写入不重复建边（唯一索引幂等）', async () => {
  const bankId = await newBank('dup');
  const causeContent = `原因事实-${ctx.runTag}`;
  const causeId = await insertTestFact(ctx, bankId, {
    content: causeContent,
    occurredAt: OCCURRED,
  });
  const effectId = await insertTestFact(ctx, bankId, {
    content: `结果事实-${ctx.runTag}`,
    causedBy: [causeContent],
    occurredAt: '2026-11-20T09:00:00.000Z',
  });
  const svc = new LinkIncrementalService(ctx.db);
  const refs = [
    {
      id: effectId,
      network: 'world_fact' as const,
      occurredAt: '2026-11-20T09:00:00.000Z',
      causedBy: [causeContent],
    },
  ];
  const first = await svc.buildCausalEdges(bankId, refs);
  assert.equal(first, 1, `首次应处理 1 条边，实际 ${first}`);
  assert.equal(await countCausalEdges(ctx, bankId), 1);
  await svc.buildCausalEdges(bankId, refs);
  const total = await countCausalEdges(ctx, bankId);
  assert.equal(total, 1, `重复写入后总边数仍应为 1（唯一索引幂等），实际 ${total}`);
  const rows = await ctx.db
    .select({
      src: memoryLinks.srcMemoryId,
      dst: memoryLinks.dstMemoryId,
    })
    .from(memoryLinks)
    .where(eq(memoryLinks.bankId, bankId));
  assert.equal(rows[0]?.src, effectId, '方向应为 src=结果');
  assert.equal(rows[0]?.dst, causeId, '方向应为 dst=原因');
  console.log(`  建边 first=${first} 重复写入后 total=${total}`);
});

test('caused_by 跨 bank 不可见（原因在他库时跳过计数）', async () => {
  const bankA = await newBank('cross-a');
  const bankB = await newBank('cross-b');
  const foreignCause = `他库原因-${ctx.runTag}`;
  await insertTestFact(ctx, bankB, {
    content: foreignCause,
    occurredAt: OCCURRED,
  });
  const effectId = await insertTestFact(ctx, bankA, {
    content: `跨库结果-${ctx.runTag}`,
    causedBy: [foreignCause, `不存在的原因-${ctx.runTag}`],
    occurredAt: '2026-11-20T09:00:00.000Z',
  });
  const svc = new LinkIncrementalService(ctx.db);
  const built = await svc.buildCausalEdges(bankA, [
    {
      id: effectId,
      network: 'world_fact' as const,
      occurredAt: '2026-11-20T09:00:00.000Z',
      causedBy: [foreignCause, `不存在的原因-${ctx.runTag}`],
    },
  ]);
  const edgesA = await countCausalEdges(ctx, bankA);
  const edgesB = await countCausalEdges(ctx, bankB);
  assert.equal(built, 0, `跨库原因不应建边，实际 ${built}`);
  assert.equal(edgesA, 0);
  assert.equal(edgesB, 0);
  const backfill = await svc.backfillCausalForBank(bankA);
  assert.equal(backfill.scanned, 1, `应扫到 1 条 causedBy 事实`);
  assert.equal(backfill.edges, 0);
  assert.equal(backfill.skipped, 2, `他库+不存在共跳过 2，实际 ${backfill.skipped}`);
  console.log(
    `  built=${built} backfill={scanned:${backfill.scanned},edges:${backfill.edges},skipped:${backfill.skipped}}`,
  );
});

test('撤回 → 还原 → 因果边可重建（端点缺失丢弃计数）', async () => {
  const bankId = await newBank('restore');
  const causeContent = `还原原因-${ctx.runTag}`;
  const causeId = await insertTestFact(ctx, bankId, {
    content: causeContent,
    occurredAt: OCCURRED,
  });
  const effectId = await insertTestFact(ctx, bankId, {
    content: `还原结果-${ctx.runTag}`,
    causedBy: [causeContent],
    occurredAt: '2026-11-20T09:00:00.000Z',
  });
  const svc = new LinkIncrementalService(ctx.db);
  await svc.buildCausalEdges(bankId, [
    {
      id: effectId,
      network: 'world_fact' as const,
      occurredAt: '2026-11-20T09:00:00.000Z',
      causedBy: [causeContent],
    },
  ]);
  assert.equal(await countCausalEdges(ctx, bankId), 1);

  const links = await captureAndDeleteLinks(ctx.db, bankId, effectId);
  const preimage = await capturePreimage(ctx.db, 'world_facts', effectId);
  assert.equal(links.length, 1, '撤回应捕获 1 条边');
  assert.notEqual(preimage, null, '撤回应捕获原行快照');
  await ctx.db.delete(worldFacts).where(eq(worldFacts.id, effectId));
  assert.equal(await countCausalEdges(ctx, bankId), 0, '撤回后边应删除');
  const archived = await ctx.db
    .insert(invalidatedMemoryUnits)
    .values({
      bankId,
      sourceTable: 'world_facts',
      sourceId: effectId,
      content: `还原结果-${ctx.runTag}`,
      reason: 'unit_test',
      causalLinks: links,
      preimage,
    })
    .returning({ id: invalidatedMemoryUnits.id });
  const archiveId = archived[0]?.id;
  assert.notEqual(archiveId, undefined);
  await ctx.db.delete(memoryLinks).where(eq(memoryLinks.bankId, bankId));

  const view = new ConsolidationViewService(ctx.db);
  const restored = await view.restore(archiveId as string);
  assert.equal(restored.restoredId, effectId);
  assert.equal(restored.rebuiltLinks, 1, `应重建 1 条边，实际 ${restored.rebuiltLinks}`);
  assert.equal(restored.droppedLinks, 0);
  assert.equal(await countCausalEdges(ctx, bankId), 1, '还原后边应回到 1');
  const rows = await ctx.db
    .select({ src: memoryLinks.srcMemoryId, dst: memoryLinks.dstMemoryId })
    .from(memoryLinks)
    .where(eq(memoryLinks.bankId, bankId));
  assert.equal(rows[0]?.src, effectId);
  assert.equal(rows[0]?.dst, causeId);
  console.log(
    `  撤回捕获=${links.length} 还原={rebuilt:${restored.rebuiltLinks},dropped:${restored.droppedLinks}}`,
  );

  await assert.rejects(
    () => view.restore(archiveId as string),
    /已还原过/,
    '重复还原应被拒绝',
  );
});

test('history 限长 20 生效（最新在前，最旧裁掉，脏输入过滤）', () => {
  const mk = (i: number) => ({
    answer: `a${i}`,
    refreshedAt: null,
    capturedAt: new Date(1700000000000 + i).toISOString(),
  });
  let hist = appendModelHistory([], mk(0));
  for (let i = 1; i < 25; i += 1) {
    hist = appendModelHistory(hist, mk(i));
  }
  assert.equal(HISTORY_LIMIT, 20);
  assert.equal(hist.length, 20, `25 次追加后应保留 20 条，实际 ${hist.length}`);
  assert.equal(hist[0]?.answer, 'a24', '最新应在最前');
  assert.equal(hist[19]?.answer, 'a5', '最旧应裁到 a5');
  const dirty = appendModelHistory(
    [mk(0), { bad: 1 }, null, 'x'],
    mk(99),
  );
  assert.equal(dirty.length, 2, '脏输入应被过滤');
  assert.equal(dirty[0]?.answer, 'a99');
  const fromNull = appendModelHistory(null, mk(1));
  assert.equal(fromNull.length, 1, '空历史应正常起始');
  console.log(`  25 次追加后 length=${hist.length} 首=${hist[0]?.answer} 尾=${hist[19]?.answer}`);
});
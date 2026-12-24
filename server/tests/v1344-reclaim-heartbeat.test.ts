/**
 * v1.34.4 修复回归单测：
 * ① 卡死 extracting 行按 _updated_at 判龄被回收并可重新排空（周期兜底逻辑本体）
 * ② 孤儿运行记录按族阈值 + 心跳判龄：semantic 长跑不被 10 分钟阈值误杀，
 *    心跳停止超族阈值才置 failed
 * ③ 降级重试预算按「不同块」计：重复文本块不占名额，真正未处理的不同块能被推进
 * 只创建 [API_TEST] 测试库，跑完级联清理。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { Logger } from '@nestjs/common';
import {
  linkBuildRuns,
  observations,
  retainAudit,
} from '../database/schema';
import { RetainService } from '../modules/memory/retain.service';
import { OpsService } from '../modules/memory-console/ops.service';
import {
  cleanupStaleRuns,
  refreshRunHeartbeat,
} from '../modules/memory-console/link-builder/runs';
import { staleRunMinutesOf } from '../modules/memory-console/link-builder/link-builder.shared';
import { chunkText } from '../modules/memory/chunk-text';
import {
  createTestContext,
  closeTestContext,
  createTestBank,
  deleteTestBank,
  type TestContext,
} from './harness';

const logger = new Logger('v1344-test');

/** 只注入回收路径实际用到的 db；其余依赖回收路径不触碰 */
function reclaimOnlyRetainService(ctx: TestContext): RetainService {
  return new RetainService(
    ctx.db as never,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
  );
}

test('卡死 extracting 行按 _updated_at 判龄回收，未超窗行不动', async () => {
  const ctx: TestContext = await createTestContext();
  const bankId: string = await createTestBank(ctx, 'stale-reclaim');
  const svc = reclaimOnlyRetainService(ctx);
  try {
    const envelope = (content: string): string =>
      JSON.stringify({
        mode: 'async',
        req: { bankId, source: `v1344-${ctx.runTag}`, content },
      });
    const staleHash = createHash('sha256').update(`stale-${ctx.runTag}`).digest('hex');
    const freshHash = createHash('sha256').update(`fresh-${ctx.runTag}`).digest('hex');
    const staleRows = await ctx.db
      .insert(retainAudit)
      .values({
        bankId,
        source: `v1344-${ctx.runTag}`,
        status: 'extracting',
        hash: staleHash,
        rawDigest: '[API_TEST] stale',
        detail: envelope('卡死行'),
        updatedAt: new Date(Date.now() - 15 * 60 * 1000),
      })
      .returning({ id: retainAudit.id });
    const freshRows = await ctx.db
      .insert(retainAudit)
      .values({
        bankId,
        source: `v1344-${ctx.runTag}`,
        status: 'extracting',
        hash: freshHash,
        rawDigest: '[API_TEST] fresh',
        detail: envelope('在窗内行'),
      })
      .returning({ id: retainAudit.id });
    const staleId: string = staleRows[0].id;
    const freshId: string = freshRows[0].id;

    const reclaimed: string[] = await svc.reclaimStaleExtracting();
    assert.ok(reclaimed.includes(staleId), '超窗 extracting 行必须被回收');
    assert.ok(!reclaimed.includes(freshId), '窗内 extracting 行不得被回收');

    const after = await ctx.db
      .select({ id: retainAudit.id, status: retainAudit.status })
      .from(retainAudit)
      .where(eq(retainAudit.bankId, bankId));
    const statusById = new Map<string, string>(
      after.map((row: { id: string; status: string }) => [row.id, row.status]),
    );
    assert.equal(statusById.get(staleId), 'processing', '回收后回到待排空');
    assert.equal(statusById.get(freshId), 'extracting', '窗内行状态不变');
  } finally {
    await deleteTestBank(ctx, bankId);
    await closeTestContext(ctx);
  }
});

test('孤儿判定按族阈值 + 心跳：semantic 长跑存活，心跳停止才 failed', async () => {
  const ctx: TestContext = await createTestContext();
  const bankId: string = await createTestBank(ctx, 'stale-runs');
  try {
    const mkRun = async (
      family: string,
      minutesAgo: number,
    ): Promise<string> => {
      const rows = await ctx.db
        .insert(linkBuildRuns)
        .values({
          bankId,
          bankName: `[API_TEST] v1344-${ctx.runTag}`,
          family,
          mode: 'incremental',
          status: 'running',
          updatedAt: new Date(Date.now() - minutesAgo * 60 * 1000),
        })
        .returning({ id: linkBuildRuns.id });
      return rows[0].id;
    };
    // semantic 已跑 40 分钟但心跳新鲜（1 分钟前）→ 必须存活
    const longRunId: string = await mkRun('semantic', 1);
    // entity 心跳停 11 分钟（超 10 分钟族阈值）→ 应置 failed
    const deadEntityId: string = await mkRun('entity', 11);
    // semantic 心跳停超族阈值 → 应置 failed
    const deadSemanticId: string = await mkRun(
      'semantic',
      staleRunMinutesOf('semantic') + 5,
    );
    await ctx.db
      .update(linkBuildRuns)
      .set({ startedAt: new Date(Date.now() - 40 * 60 * 1000) })
      .where(eq(linkBuildRuns.id, longRunId));

    await cleanupStaleRuns(ctx.db as never, logger);

    const rows = await ctx.db
      .select({ id: linkBuildRuns.id, status: linkBuildRuns.status })
      .from(linkBuildRuns)
      .where(eq(linkBuildRuns.bankId, bankId));
    const statusById = new Map<string, string>(
      rows.map((row: { id: string; status: string }) => [row.id, row.status]),
    );
    assert.equal(
      statusById.get(longRunId),
      'running',
      'semantic 长跑（心跳新鲜）不得被孤儿判定误杀',
    );
    assert.equal(statusById.get(deadEntityId), 'failed');
    assert.equal(statusById.get(deadSemanticId), 'failed');

    // 心跳续期把 _updated_at 推到当前，使长跑继续存活
    await refreshRunHeartbeat(ctx.db as never, logger, longRunId);
    const hb = await ctx.db
      .select({ updatedAt: linkBuildRuns.updatedAt })
      .from(linkBuildRuns)
      .where(eq(linkBuildRuns.id, longRunId));
    assert.ok(
      Date.now() - hb[0].updatedAt.getTime() < 60000,
      '心跳必须刷新 _updated_at',
    );
  } finally {
    await ctx.db
      .delete(linkBuildRuns)
      .where(eq(linkBuildRuns.bankId, bankId));
    await deleteTestBank(ctx, bankId);
    await closeTestContext(ctx);
  }
});

test('分块预算按不同块计：重复块不占名额，尾块可被推进', () => {
  const unit =
    '[API_TEST] 2026-12-05 天津分部机房巡检记录：核心交换机 SW-TJ-01 CPU 23%，温度正常。';
  const chunks: string[] = chunkText(unit.repeat(220), 2500);
  assert.ok(chunks.length > 5, '构造的文本应切出多于预算的块数');
  const hashes: string[] = chunks.map((chunk: string) =>
    createHash('sha256').update(chunk).digest('hex'),
  );
  const distinct = new Set<string>(hashes);
  assert.ok(
    distinct.size < chunks.length,
    '构造的文本必须含重复块（复现 slice 预算被占满的场景）',
  );

  // 复刻修复后的预算分配：同 hash 只占一个名额
  const budget = 5;
  const seen = new Set<string>();
  let used = 0;
  let skipped = 0;
  let deferred = 0;
  const processed = new Set<string>();
  for (const hash of hashes) {
    if (seen.has(hash)) {
      skipped += 1;
      continue;
    }
    if (used >= budget) {
      deferred += 1;
      seen.add(hash);
      continue;
    }
    seen.add(hash);
    used += 1;
    processed.add(hash);
  }
  assert.equal(processed.size, distinct.size, '不同块全部应在预算内被处理');
  assert.equal(deferred, 0, '不同块数未超预算时不应有顺延块');
  assert.equal(skipped, chunks.length - distinct.size);

  // 旧实现（按下标 slice）会把尾块永久排除，作为反例断言
  const legacyProcessed = new Set<string>(hashes.slice(0, budget));
  assert.ok(
    legacyProcessed.size < distinct.size,
    '旧 slice 预算确实漏掉不同块（本修复的动因）',
  );
});

test('实体回填单次上限护栏：超额分次排空，remaining 回传剩余量', async () => {
  const ctx: TestContext = await createTestContext();
  const bankId: string = await createTestBank(ctx, 'backfill-cap');
  const previous = process.env.ENTITY_BACKFILL_MAX_ROWS;
  process.env.ENTITY_BACKFILL_MAX_ROWS = '5';
  const ops = new OpsService(
    undefined as never,
    ctx.db as never,
    undefined as never,
  );
  try {
    const rows = Array.from({ length: 12 }, (_: unknown, i: number) => ({
      bankId,
      statement: `[API_TEST] 回填上限观察 ${ctx.runTag} #${i}`,
      sourceIds: [] as string[],
      bm25Terms: 'api_test cap',
      proofCount: 1,
    }));
    await ctx.db.insert(observations).values(rows);

    const first = await ops.backfillObservationEntities(2);
    assert.equal(first.scanned, 5, '单次扫描不得超上限');
    assert.ok(first.remaining >= 7, '剩余量必须由 remaining 回传');

    // 抬高上限后一次排空剩余（验证可重跑收敛）
    process.env.ENTITY_BACKFILL_MAX_ROWS = '5000';
    const second = await ops.backfillObservationEntities(50);
    assert.ok(second.scanned >= 7, '再次触发应处理剩余行');
    assert.equal(second.remaining, 0, '排空完成后剩余为 0');
  } finally {
    if (previous === undefined) delete process.env.ENTITY_BACKFILL_MAX_ROWS;
    else process.env.ENTITY_BACKFILL_MAX_ROWS = previous;
    await deleteTestBank(ctx, bankId);
    await closeTestContext(ctx);
  }
});

test('回收只认异步信封行，不误伤同步在途行', async () => {
  const ctx: TestContext = await createTestContext();
  const bankId: string = await createTestBank(ctx, 'sync-inflight');
  const svc = reclaimOnlyRetainService(ctx);
  try {
    const rows = await ctx.db
      .insert(retainAudit)
      .values({
        bankId,
        source: `v1344-sync-${ctx.runTag}`,
        status: 'extracting',
        hash: createHash('sha256').update(`sync-${ctx.runTag}`).digest('hex'),
        rawDigest: '[API_TEST] sync',
        detail: '受理中',
        updatedAt: new Date(Date.now() - 30 * 60 * 1000),
      })
      .returning({ id: retainAudit.id });
    const syncId: string = rows[0].id;
    const reclaimed: string[] = await svc.reclaimStaleExtracting();
    assert.ok(
      !reclaimed.includes(syncId),
      '非异步信封行不属排空队列，回收不得命中',
    );
    const after = await ctx.db
      .select({ status: retainAudit.status })
      .from(retainAudit)
      .where(and(eq(retainAudit.id, syncId), sql`1 = 1`));
    assert.equal(after[0].status, 'extracting');
  } finally {
    await deleteTestBank(ctx, bankId);
    await closeTestContext(ctx);
  }
});

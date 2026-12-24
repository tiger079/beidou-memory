/**
 * v1.28.1 连带修复单测：手工复健刷新 lastUsedAt，
 * 且老卡（createdAt 超闲置窗口）复健后不被闲置扫描再次归档。
 * 只创建 [API_TEST] 测试库，跑完级联清理。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { skillCards, skillEvents } from '../database/schema';
import { SkillLifecycleService } from '../modules/memory/skill-lifecycle.service';
import { getSkillLifecycleParams } from '../modules/memory/skill-lifecycle.config';
import {
  createTestContext,
  closeTestContext,
  createTestBank,
  deleteTestBank,
  type TestContext,
} from './harness';

test('复健刷新 lastUsedAt 且闲置扫描不再误归档老卡', async () => {
  const ctx: TestContext = await createTestContext();
  const bankId: string = await createTestBank(ctx, 'rehab-idle');
  const svc = new SkillLifecycleService(ctx.db as never);
  try {
    const params = getSkillLifecycleParams();
    const oldDate = new Date(
      Date.now() - (params.idleArchiveDays + 10) * 86400000,
    );
    const rows = await ctx.db
      .insert(skillCards)
      .values({
        bankId,
        name: `[API_TEST]复健闲置卡-${ctx.runTag}`,
        invocationGuide: '复健闲置链路验证',
        procedureJson: [] as unknown[],
        parametersJson: {} as Record<string, unknown>,
        examplesJson: [] as unknown[],
        decisionGuidanceJson: {} as Record<string, unknown>,
        status: 'archived',
        sourceMemoryIds: [] as string[],
        version: 1,
        createdAt: oldDate,
        lastUsedAt: oldDate,
      })
      .returning({ id: skillCards.id });
    const cardId: string = rows[0].id;

    const rehabbed = await svc.manualRehab(bankId, cardId);
    assert.equal(rehabbed.status, 'candidate');

    const afterRehab = await ctx.db
      .select({ lastUsedAt: skillCards.lastUsedAt })
      .from(skillCards)
      .where(eq(skillCards.id, cardId));
    const lastUsed: Date | null = afterRehab[0].lastUsedAt;
    assert.ok(lastUsed !== null, '复健后 lastUsedAt 不应为空');
    assert.ok(
      Date.now() - lastUsed.getTime() < 60000,
      '复健必须把 lastUsedAt 刷到当前时间',
    );

    const archivedCount: number = await svc.idleScanForBank(bankId);
    assert.equal(archivedCount, 0, '复健后的老卡不应被闲置扫描归档');
    const afterScan = await ctx.db
      .select({ status: skillCards.status })
      .from(skillCards)
      .where(eq(skillCards.id, cardId));
    assert.equal(afterScan[0].status, 'candidate');

    await ctx.db
      .update(skillCards)
      .set({ lastUsedAt: oldDate })
      .where(eq(skillCards.id, cardId));
    const archivedAgain: number = await svc.idleScanForBank(bankId);
    assert.equal(
      archivedAgain,
      0,
      '30 天窗口内的 rehabbed 事件应保护该卡（活跃白名单）',
    );

    await ctx.db
      .delete(skillEvents)
      .where(eq(skillEvents.skillId, cardId));
    const archivedFinally: number = await svc.idleScanForBank(bankId);
    assert.equal(archivedFinally, 1, '无任何活跃事件且超窗时应正常闲置归档');
  } finally {
    await deleteTestBank(ctx, bankId);
    await closeTestContext(ctx);
  }
});

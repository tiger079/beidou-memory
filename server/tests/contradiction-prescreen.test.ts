/**
 * L5 矛盾巡检预筛回归（v1.94.3，真实库 + [API_TEST]，跑完自清理）。
 *
 * 回归 bug：旧预筛只取 embedding 距离 [0.45, 0.7] 的中间带，把「几乎同一句话、
 * 只差一个数字/星期」的典型矛盾对排除在外（实测 周三/周四 = 0.055、
 * 3 个/5 个工作日 = 0.099），巡检稳定报「发现矛盾 0 对」。
 * 本用例用真实嵌入复现这两对，断言：
 *   ① 预筛候选里含这两对；② 整轮 scanBank 能把它们判为矛盾并落库。
 * 判定端口用确定性假实现（不调 LLM），语义等价：同主题数值/星期不一致即矛盾。
 *
 * 运行：node scripts/run-v123-tests.mjs contradiction-prescreen.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { and, eq, inArray } from 'drizzle-orm';
import {
  closeTestContext,
  createTestBank,
  createTestContext,
  deleteTestBank,
  type TestContext,
} from './harness';
import { contradictionPairs, worldFacts } from '../database/schema';
import {
  ContradictionService,
  type ContradictionJudge,
} from '../modules/memory/contradiction.service';
import {
  prescreenPairs,
  readContradictionParams,
} from '../modules/memory/contradiction-prescreen';
import type { ContradictDecision } from '../modules/memory/ai.service';

const SAMPLES: string[] = [
  '变更窗口是每周三 20:00-23:00 进行，其他时段不允许变更。',
  '变更窗口每周四 20:00-23:00 进行。',
  '生产变更需要提前 3 个工作日报备。',
  '生产变更需要提前 5 个工作日报备。',
];

/** 确定性判定：同一主题下星期/数值不一致即矛盾，其余方向给 difference */
const fakeJudge: ContradictionJudge = {
  judgeContradict: async (pairsText: string): Promise<ContradictDecision[]> => {
    const decisions: ContradictDecision[] = [];
    for (const block of pairsText.split('【对 ').slice(1)) {
      const a = /A id=([0-9a-f-]+)/.exec(block);
      const b = /B id=([0-9a-f-]+)/.exec(block);
      if (!a || !b) continue;
      const weekdayClash: boolean = block.includes('周三') && block.includes('周四');
      const leadClash: boolean =
        (block.includes('提前 3') && block.includes('提前 5')) ||
        (block.includes('提前3') && block.includes('提前5'));
      const conflict: boolean = weekdayClash || leadClash;
      decisions.push({
        aId: a[1],
        bId: b[1],
        verdict: conflict ? 'contradiction' : 'difference',
        reason: conflict ? '模拟判定：同主题的星期/数值不一致' : '模拟判定：非矛盾',
      });
    }
    return decisions;
  },
};

test('近重复冲突对（周三 vs 周四 / 3 个 vs 5 个工作日）能被预筛并按矛盾落库', async () => {
  const ctx: TestContext = await createTestContext();
  const bankId: string = await createTestBank(ctx, 'contradiction');
  try {
    await ctx.db.insert(worldFacts).values(
      SAMPLES.map((content: string) => ({
        bankId,
        content,
        source: 'openapi',
      })),
    );
    const withEmbedding = await ctx.db
      .select({ id: worldFacts.id, embedding: worldFacts.embedding })
      .from(worldFacts)
      .where(eq(worldFacts.bankId, bankId));
    assert.equal(withEmbedding.length, SAMPLES.length, '样本事实已写入');
    assert.ok(
      withEmbedding.every((row) => row.embedding !== null),
      '嵌入由 DB 触发器生成；环境无 rds_ai 时这条会红，需在托管库跑',
    );

    const params = readContradictionParams();
    const pairs = await prescreenPairs(ctx.db, bankId, params);
    assert.ok(
      pairs.length >= 2,
      `预筛应至少包含两对冲突（实际 ${pairs.length} 对，环境无 rds_ai 触发嵌入时会为 0）`,
    );
    const joined: string = pairs
      .map((p) => `${p.aContent}|${p.bContent}`)
      .join('\n');
    assert.match(joined, /每周三[^|]*\|[^|]*每周四|每周四[^|]*\|[^|]*每周三/u, '周三/周四对在候选内');
    assert.match(joined, /提前 3[^|]*\|[^|]*提前 5|提前 5[^|]*\|[^|]*提前 3/u, '3 个/5 个工作日对在候选内');

    const service = new ContradictionService(ctx.db, fakeJudge);
    const result = await service.scanBank(bankId);
    assert.ok(!result.skipped, '候选池达 minPool，不应整体跳过');
    assert.ok(
      result.contradictionsFound >= 1,
      `应检出至少 1 对矛盾（实际 ${result.contradictionsFound}）`,
    );

    const saved = await ctx.db
      .select({
        a: contradictionPairs.sideAExcerpt,
        b: contradictionPairs.sideBExcerpt,
      })
      .from(contradictionPairs)
      .where(eq(contradictionPairs.bankId, bankId));
    const savedText: string = saved.map((r) => `${r.a}|${r.b}`).join('\n');
    assert.match(savedText, /每周[三四]/u, '矛盾裁决里能看到变更窗口那对');
    assert.match(savedText, /工作日/u, '矛盾裁决里能看到报备天数那对');

    // 幂等：同一批再跑一次不应重复入库
    const again = await service.scanBank(bankId);
    assert.equal(again.contradictionsFound, 0, '已落库的无序对不重复新增');
  } finally {
    await ctx.db
      .delete(contradictionPairs)
      .where(eq(contradictionPairs.bankId, bankId));
    await ctx.db.delete(worldFacts).where(eq(worldFacts.bankId, bankId));
    await deleteTestBank(ctx, bankId);
    await closeTestContext(ctx);
  }
});

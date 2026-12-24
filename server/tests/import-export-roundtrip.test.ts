/**
 * v1.33.0 导入导出闭环单测（真实库，[API_TEST] 前缀，验毕级联清理）：
 * 1) 建 [API_TEST] 源库 → 两条事实 + 观察（sourceIds 指事实）+ 技能卡（sourceMemoryIds 指事实）
 * 2) 导出全分类 → 导入新库 → 计数一致、时间保真、id 重分配且跨表引用改写后指向新库真实行
 * 3) 非法载荷 400，校验失败零残留
 * 运行：node scripts/run-v123-tests.mjs import-export-roundtrip.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import {
  createTestContext,
  closeTestContext,
  deleteTestBank,
} from './harness';
import {
  banks,
  contentRefs,
  observations,
  skillCards,
  worldFacts,
} from '../database/schema';
import { BankImportService } from '../modules/memory/bank-import.service';
import { ExportService } from '../modules/memory-console/export.service';
import { NetworksService } from '../modules/memory-console/networks.service';
import { MentalModelsService } from '../modules/memory-console/mental-models.service';
import { EntitiesService } from '../modules/memory-console/entities.service';
import { SkillCardsService } from '../modules/memory-console/skill-cards.service';
import { bm25TermsOf } from '../modules/memory/bm25-tokenize';
import type { BankExportResponse } from '@shared/api.interface';

test('导入导出闭环：计数一致 + 时间保真 + id 重分配引用改写', async () => {
  const ctx = await createTestContext();
  const created: string[] = [];
  try {
    const srcRows = await ctx.db
      .insert(banks)
      .values({ name: '[API_TEST]导入导出源-v1330', background: 'roundtrip' })
      .returning();
    const srcId = srcRows[0].id;
    created.push(srcId);

    const factA = 'a1330000-0000-4000-8000-000000000001';
    const factB = 'a1330000-0000-4000-8000-000000000002';
    const contentA = '测试事实甲：导入导出闭环验证用陈述。';
    const contentB = '测试事实乙：第二条验证陈述，与甲相关。';
    await ctx.db.insert(worldFacts).values([
      {
        id: factA,
        bankId: srcId,
        content: contentA,
        source: '[API_TEST] roundtrip',
        occurredAt: new Date('2026-12-01T00:00:00.000Z'),
        entities: ['测试实体甲'],
        causedBy: [],
        datePrecision: 'day',
        bm25Terms: bm25TermsOf(contentA),
        createdAt: new Date('2026-12-01T08:00:00.000Z'),
        speaker: 'user',
        context: '来自运维群',
        tags: ['api-test', 'user:ops'],
      },
      {
        id: factB,
        bankId: srcId,
        content: contentB,
        source: '[API_TEST] roundtrip',
        occurredAt: new Date('2026-12-02T00:00:00.000Z'),
        entities: ['测试实体甲'],
        causedBy: [contentA],
        datePrecision: 'day',
        bm25Terms: bm25TermsOf(contentB),
        createdAt: new Date('2026-12-02T08:00:00.000Z'),
        speaker: 'assistant',
        tags: ['api-test'],
      },
    ]);
    const refId = 'a1330000-0000-4000-8000-000000000005';
    await ctx.db.insert(contentRefs).values({
      id: refId,
      bankId: srcId,
      refType: 'speaker_fulltext',
      source: '[API_TEST] roundtrip',
      contentHash: 'roundtrip-v1940',
      fulltext: '[user] 测试事实甲：导入导出闭环验证用陈述。',
      charCount: 24,
      speaker: 'user',
      context: '来自运维群',
      tags: ['api-test'],
    });
    const obsId = 'a1330000-0000-4000-8000-000000000003';
    const cardId = 'a1330000-0000-4000-8000-000000000004';
    await ctx.db.insert(observations).values({
      id: obsId,
      bankId: srcId,
      statement: '测试观察：吸收事实甲。',
      confidence: 0.8,
      proofCount: 1,
      sourceIds: [factA],
      entities: ['测试实体甲'],
      bm25Terms: bm25TermsOf('测试观察：吸收事实甲。'),
      createdAt: new Date('2026-12-03T08:00:00.000Z'),
      speaker: 'user',
      context: '来自运维群',
      tags: ['api-test'],
    });
    await ctx.db.insert(skillCards).values({
      id: cardId,
      bankId: srcId,
      name: '[API_TEST]导入导出技能-v1330',
      sourceMemoryIds: [factA, factB],
      eta: 0.6,
      status: 'candidate',
    });

    const exportSvc = new ExportService(
      ctx.db,
      new NetworksService(ctx.db),
      new MentalModelsService(ctx.db, undefined as never, undefined as never),
      new EntitiesService(ctx.db),
      new SkillCardsService(ctx.db),
    );
    const exported = await exportSvc.buildExport(srcId);
    assert.equal(exported.counts.worldFacts, 2);
    assert.equal(exported.counts.observations, 1);
    assert.equal(exported.counts.skillCards, 1);
    assert.ok(Array.isArray(exported.networks?.contentRefs));

    const importSvc = new BankImportService(ctx.db);
    const result = await importSvc.importBank({
      name: '[API_TEST]导入导出目标-v1330',
      data: exported,
    });
    created.push(result.bank.id);
    assert.equal(result.imported.worldFacts, 2);
    assert.equal(result.imported.observations, 1);
    assert.equal(result.imported.skillCards, 1);
    assert.notEqual(result.bank.id, srcId);
    assert.equal(result.bank.name, '[API_TEST]导入导出目标-v1330');

    const rows = await ctx.db
      .select()
      .from(worldFacts)
      .where(eq(worldFacts.bankId, result.bank.id));
    assert.equal(rows.length, 2);
    assert.ok(
      rows.every((r) => r.id !== factA && r.id !== factB),
      'id 已重分配（全库唯一主键，源库健在时不可保留）',
    );
    const byContent = new Map(rows.map((r) => [r.content, r]));
    const rowA = byContent.get(contentA);
    assert.ok(rowA);
    assert.equal(rowA.datePrecision, 'day');
    assert.equal(rowA.createdAt.toISOString(), '2026-12-01T08:00:00.000Z');
    assert.ok(rowA.bm25Terms && rowA.bm25Terms.length > 0, 'bm25 重算');
    assert.ok(rowA.entitiesBackfilledAt, '哨兵已写');
    const rowB = byContent.get(contentB);
    assert.ok(rowB);
    assert.deepEqual(rowB.causedBy, [contentA]);
    assert.equal(rowA.speaker, 'user', 'speaker 随导出/导入保留');
    assert.equal(rowA.context, '来自运维群', 'context 随导出/导入保留');
    assert.deepEqual(rowA.tags, ['api-test', 'user:ops'], 'tags 随导出/导入保留');
    assert.equal(rowB.speaker, 'assistant');
    assert.equal(rowB.context, null);
    assert.deepEqual(rowB.tags, ['api-test']);

    const obsRows = await ctx.db
      .select()
      .from(observations)
      .where(eq(observations.bankId, result.bank.id));
    assert.equal(obsRows.length, 1);
    assert.equal(obsRows[0].speaker, 'user');
    assert.equal(obsRows[0].context, '来自运维群');
    assert.deepEqual(obsRows[0].tags, ['api-test']);
    assert.deepEqual(
      obsRows[0].sourceIds,
      [rowA.id],
      '观察 sourceIds 已改写指向新库事实行',
    );
    const cardRows = await ctx.db
      .select()
      .from(skillCards)
      .where(eq(skillCards.bankId, result.bank.id));
    assert.equal(cardRows.length, 1);
    assert.deepEqual(
      new Set(cardRows[0].sourceMemoryIds as string[]),
      new Set([rowA.id, rowB.id]),
      '技能卡 sourceMemoryIds 已改写指向新库事实行',
    );

    const refRows = await ctx.db
      .select()
      .from(contentRefs)
      .where(eq(contentRefs.bankId, result.bank.id));
    assert.equal(refRows.length, 1);
    assert.equal(refRows[0].speaker, 'user', 'content_refs 的 speaker 也保留');
    assert.equal(refRows[0].context, '来自运维群');
    assert.deepEqual(refRows[0].tags, ['api-test']);

    // 老格式（v1.94.0 之前的导出文件：三列全缺）必须能导，按 null/[] 处理
    const legacy = JSON.parse(JSON.stringify(exported)) as BankExportResponse;
    const stripSpeakerFields = (row: Record<string, unknown>): void => {
      delete row.speaker;
      delete row.tags;
      delete row.context;
    };
    for (const row of legacy.networks?.worldFacts ?? []) {
      stripSpeakerFields(row as unknown as Record<string, unknown>);
    }
    for (const row of legacy.networks?.observations ?? []) {
      stripSpeakerFields(row as unknown as Record<string, unknown>);
    }
    for (const row of legacy.networks?.contentRefs ?? []) {
      stripSpeakerFields(row as unknown as Record<string, unknown>);
    }
    const legacyResult = await importSvc.importBank({
      name: '[API_TEST]导入导出老格式-v1940',
      data: legacy,
    });
    created.push(legacyResult.bank.id);
    assert.equal(legacyResult.imported.worldFacts, 2);
    const legacyRows = await ctx.db
      .select()
      .from(worldFacts)
      .where(eq(worldFacts.bankId, legacyResult.bank.id));
    assert.equal(legacyRows.length, 2);
    assert.ok(
      legacyRows.every((r) => r.speaker === null),
      '老格式缺 speaker 时落 null，不猜',
    );
    assert.ok(
      legacyRows.every((r) => Array.isArray(r.tags) && r.tags.length === 0),
      '老格式缺 tags 时落空数组',
    );
  } finally {
    for (const id of created) {
      await deleteTestBank(ctx, id);
    }
    await closeTestContext(ctx);
  }
});

test('非法载荷拒绝：缺 bank / 非数组段 / 空名称', async () => {
  const ctx = await createTestContext();
  try {
    const importSvc = new BankImportService(ctx.db);
    await assert.rejects(
      importSvc.importBank({ data: {} as BankExportResponse }),
      /不是有效的北斗导出/,
    );
    const bad = {
      bank: { id: 'b1330000-0000-4000-8000-000000000001', name: 'x' },
      networks: { worldFacts: 'not-array' },
    } as unknown as BankExportResponse;
    await assert.rejects(importSvc.importBank({ data: bad }), /非数组字段/);
    const empty = {
      bank: { id: 'b1330000-0000-4000-8000-000000000001', name: '' },
    } as unknown as BankExportResponse;
    await assert.rejects(
      importSvc.importBank({ data: empty }),
      /名称不能为空/,
    );
    const remaining = await ctx.db
      .select({ id: banks.id })
      .from(banks)
      .where(eq(banks.name, 'x'));
    assert.equal(remaining.length, 0, '校验失败不产生残留库');
  } finally {
    await closeTestContext(ctx);
  }
});

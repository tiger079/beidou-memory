import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  SETUP_CHECK_IDS,
  SETUP_CHECK_TITLES,
  SETUP_FIX_ACTIONS,
  statusOfFindings,
} from '@server/platform/adapters/local/setup/setup.types';
import {
  decidePlanGroup,
  verdictOfPlan,
} from '@server/platform/adapters/local/setup/checks/setup-plan.check';
import {
  isModelsListUnsupported,
  embeddingProbe,
  resetModelProbeCache,
} from '@server/platform/adapters/local/setup/checks/setup-model-probe';
import { headlineOfParts } from '@server/platform/adapters/local/setup/setup-health.service';
import type { AnnShadowConfig } from '@server/modules/ai-providers/ann-shadow.config';
import {
  annDisabledMessage,
  annGapMessage,
  annIndexMissingMessage,
  annPlanNotUsedMessage,
  annPlanSettingMessage,
  annSmallDataMessage,
  ANN_PLAN_MIN_ROWS,
  type AnnShadowHealth,
  type AnnShadowProbe,
} from '@server/modules/ai-providers/ann-shadow.check';

/**
 * 部署体检契约（v1.57.6 一期第 2 轮，v1.57.7 修订）。
 *
 * 钉住的三条：
 * 1. `EXPLAIN ANALYZE` 超时必须**降级为 warn**（计划已确认、未实测耗时），不能标红；
 * 2. **数据量不足必须 ok**（新部署要能全绿），且「跳过」只能出现在前置项真失败时，
 *    `skippedBy` 记真实原因码；
 * 3. 组对象只允许 `fixActions: string[]`，不允许 `fixable` / `fixAction` 回流。
 */

const ANN_INDEX_SCAN_PLAN = [
  'Limit  (cost=0.00..1.00 rows=20 width=16)',
  '  ->  Index Scan using idx_world_facts_embedding_ann on world_facts',
].join('\n');

const SEQ_SCAN_PLAN = [
  'Limit  (cost=0.00..900.00 rows=20 width=16)',
  '  ->  Sort  (cost=800.00..900.00 rows=20000 width=16)',
].join('\n');

const CONFIG: AnnShadowConfig = {
  active: true,
  reason: '',
  dims: 4096,
  annDims: 4000,
  candidates: 100,
  efSearch: 100,
  maxScanTuples: 20000,
};

const PROBE: AnnShadowProbe = {
  total: 5000,
  embedded: 5000,
  indexCount: 3,
  topBankId: '00000000-0000-0000-0000-000000000000',
  topBankRows: 4000,
  plan: ANN_INDEX_SCAN_PLAN,
};

function shadowHealth(overrides: Partial<AnnShadowHealth> = {}): AnnShadowHealth {
  return {
    active: true,
    reason: '',
    strict: true,
    config: CONFIG,
    checked: { columns: true, indexes: true, planSettings: true, plan: true },
    columnTypes: {},
    validIndexCount: 3,
    planSettings: ['random_page_cost=1.1'],
    hasRandomPageCost: true,
    annGapCount: 0,
    probe: null,
    issues: [],
    ...overrides,
  };
}

test('13 组检查项 id 顺序固定、标题非空', () => {
  assert.equal(SETUP_CHECK_IDS.length, 13);
  assert.deepEqual(
    SETUP_CHECK_IDS.map((id) => id),
    [
      'db-connection',
      'schema',
      'vector-contract',
      'triggers',
      'embedding-coverage',
      'ann-columns',
      'ann-indexes',
      'plan-settings',
      'ann-plan',
      'model-connectivity',
      'mcp-endpoint',
      'db-migrations',
      'tls-cookie',
    ],
  );
  for (const id of SETUP_CHECK_IDS) {
    assert.ok(SETUP_CHECK_TITLES[id].length > 0);
  }
});

test('EXPLAIN ANALYZE 超时：降级为 warn，文案写明未实测耗时', () => {
  const verdict = verdictOfPlan({
    plan: ANN_INDEX_SCAN_PLAN,
    share: 0.9,
    analyzedMs: null,
    timedOut: true,
    timeoutMs: 5000,
  });
  assert.equal(verdict.status, 'warn');
  assert.notEqual(verdict.status, 'fail');
  assert.equal(verdict.finding.code, 'plan-timeout');
  assert.equal(verdict.finding.severity, 'warn');
  assert.match(verdict.finding.message, /超过 5000ms/u);
  assert.match(verdict.finding.message, /计划已确认但未实测耗时/u);
});

test('走 HNSW 索引：ok，并带实测耗时', () => {
  const verdict = verdictOfPlan({
    plan: ANN_INDEX_SCAN_PLAN,
    share: 0.9,
    analyzedMs: 37.4,
    timedOut: false,
    timeoutMs: 5000,
  });
  assert.equal(verdict.status, 'ok');
  assert.equal(verdict.finding.code, 'plan-ann');
  assert.match(verdict.finding.message, /实测 37ms/u);
});

test('小库非 HNSW 计划：ok（占比 ≤50% 属预期，不标 warn）', () => {
  const verdict = verdictOfPlan({
    plan: SEQ_SCAN_PLAN,
    share: 0.5,
    analyzedMs: 12,
    timedOut: false,
    timeoutMs: 5000,
  });
  assert.equal(verdict.status, 'ok');
  assert.equal(verdict.finding.code, 'plan-small-bank');
});

test('大库非 HNSW 计划：warn（体检不退出，指向计划参数组）', () => {
  const verdict = verdictOfPlan({
    plan: SEQ_SCAN_PLAN,
    share: 0.51,
    analyzedMs: 1518,
    timedOut: false,
    timeoutMs: 5000,
  });
  assert.equal(verdict.status, 'warn');
  assert.equal(verdict.finding.code, 'plan-not-used');
});

test('数据量不足：ok + plan-not-applicable（新部署不该有 unknown）', () => {
  const decision = decidePlanGroup(
    shadowHealth({
      probe: { ...PROBE, total: 1, topBankRows: 1 },
      issues: [
        {
          code: 'plan-small-data',
          severity: 'info',
          message: annSmallDataMessage(1),
        },
      ],
    }),
  );
  assert.equal(decision.kind, 'ready');
  if (decision.kind !== 'ready') return;
  assert.equal(decision.result.status, 'ok');
  assert.equal(decision.result.findings[0].code, 'plan-not-applicable');
  assert.match(
    decision.result.findings[0].message,
    new RegExp(`数据量不足以判定计划（1 行，阈值 ${ANN_PLAN_MIN_ROWS}）`, 'u'),
  );
  assert.equal(decision.result.detail?.minRows, ANN_PLAN_MIN_ROWS);
  assert.equal(decision.result.detail?.applicable, false);
});

test('前置项真失败才叫跳过：skippedBy 用真实原因码并指名该修哪组', () => {
  const decision = decidePlanGroup(
    shadowHealth({
      checked: { columns: true, indexes: false, planSettings: false, plan: false },
      validIndexCount: 0,
      issues: [
        {
          code: 'column-mismatch',
          severity: 'fatal',
          message: 'world_facts.embedding_ann 实际为 (缺失)，期望 halfvec(4000)。',
        },
      ],
    }),
  );
  assert.equal(decision.kind, 'ready');
  if (decision.kind !== 'ready') return;
  assert.equal(decision.result.status, 'unknown');
  assert.equal(decision.result.detail?.skippedBy, 'column-mismatch');
  assert.match(decision.result.findings[0].message, /影子列形态与缺口/u);
  assert.equal(
    decision.result.findings[0].message.includes('尚未就绪'),
    false,
    '不得再用「尚未就绪」这种不指明原因的文案',
  );
});

test('大库计划不走索引（strict 下 fatal）：交回实测，不算跳过', () => {
  const decision = decidePlanGroup(
    shadowHealth({
      probe: PROBE,
      issues: [{ code: 'plan-not-used', severity: 'fatal', message: 'x' }],
    }),
  );
  assert.equal(decision.kind, 'measure');
});

test('组对象字段形状：只有 fixActions，没有 fixable / fixAction', () => {
  const decision = decidePlanGroup(
    shadowHealth({
      issues: [
        { code: 'plan-small-data', severity: 'info', message: annSmallDataMessage(1) },
      ],
    }),
  );
  assert.equal(decision.kind, 'ready');
  if (decision.kind !== 'ready') return;
  const group = {
    id: 'ann-plan',
    title: SETUP_CHECK_TITLES['ann-plan'],
    ...decision.result,
  };
  assert.deepEqual(Object.keys(group).sort(), [
    'detail',
    'findings',
    'fixActions',
    'id',
    'status',
    'title',
  ]);
  assert.ok(Array.isArray(group.fixActions));

  // 前端镜像类型同样不许回流（用户实测见过 fixable:null，本分支历史里没有过 → 防合并残留）
  const mirror = 'client/src/api/deploy-health/types.ts';
  if (existsSync(mirror)) {
    const source = readFileSync(mirror, 'utf8');
    assert.equal(source.includes('fixable'), false, '前端镜像不应有 fixable');
    assert.equal(
      /fixAction\s*[?:]/u.test(source),
      false,
      '前端镜像不应有 fixAction 单数字段',
    );
  }
});

test('GET /models 的 404/405 视为「网关不提供列表」，不算异常', () => {
  assert.equal(isModelsListUnsupported(404), true);
  assert.equal(isModelsListUnsupported(405), true);
  assert.equal(isModelsListUnsupported(200), false);
  assert.equal(isModelsListUnsupported(500), false);
  assert.equal(isModelsListUnsupported(null), false);
});

test('组 headline（v1.59.0）：fail 优先、只取首行、无 findings 用 note', () => {
  assert.equal(
    headlineOfParts([
      { code: 'a', severity: 'info', message: '信息行' },
      { code: 'b', severity: 'fail', message: '真问题\n第二行细节' },
    ]),
    '真问题',
  );
  assert.equal(
    headlineOfParts([{ code: 'c', severity: 'warn', message: '告警行' }]),
    '告警行',
  );
  assert.equal(headlineOfParts([], { note: '本次体检无发现' }), '本次体检无发现');
  assert.equal(headlineOfParts([]), '本次体检无发现');
  const long: string = 'x'.repeat(200);
  const clipped: string = headlineOfParts([
    { code: 'd', severity: 'fail', message: long },
  ]);
  assert.equal(clipped.endsWith('…'), true);
  assert.equal(clipped.length <= 161, true);
});

test('结构断言：组装组时必须填 headline（否则卡片没有一句话结论）', () => {
  const source = readFileSync(
    'server/platform/adapters/local/setup/setup-health.service.ts',
    'utf8',
  );
  assert.equal(
    source.includes('headline: headlineOfParts('),
    true,
    'collectGroups 组装时漏掉 headline 会让页面卡片拿不到结论',
  );
});

test('未配置模型端点时嵌入探测返回「未配置」而不是抛错', async () => {
  const savedBase = process.env.LLM_BASE_URL;
  const savedModel = process.env.LLM_EMBED_MODEL;
  delete process.env.LLM_BASE_URL;
  delete process.env.LLM_EMBED_MODEL;
  resetModelProbeCache();
  try {
    const probe = await embeddingProbe();
    assert.equal(probe.configured, false);
    assert.equal(probe.ok, false);
    assert.equal(probe.dims, null);
    assert.ok(probe.error !== null);
  } finally {
    if (savedBase !== undefined) process.env.LLM_BASE_URL = savedBase;
    if (savedModel !== undefined) process.env.LLM_EMBED_MODEL = savedModel;
    resetModelProbeCache();
  }
});

test('组状态推导：fail 优先于 warn，无发现即 ok', () => {
  assert.equal(statusOfFindings([]), 'ok');
  assert.equal(
    statusOfFindings([{ code: 'a', message: 'a', severity: 'info' }]),
    'ok',
  );
  assert.equal(
    statusOfFindings([{ code: 'a', message: 'a', severity: 'warn' }]),
    'warn',
  );
  assert.equal(
    statusOfFindings([
      { code: 'a', message: 'a', severity: 'warn' },
      { code: 'b', message: 'b', severity: 'fail' },
    ]),
    'fail',
  );
});

test('启动自检文案逐字不变（线上排障靠这几句）', () => {
  assert.equal(
    annDisabledMessage('EMBED_ANN_SHADOW 未设置（默认 off）'),
    'ANN shadow: disabled (EMBED_ANN_SHADOW 未设置（默认 off）)',
  );
  assert.match(annIndexMissingMessage(0), /^有效影子索引 0 个，期望 3 个。/u);
  assert.match(annIndexMissingMessage(0), /ann-index\.sql/u);
  assert.match(annPlanSettingMessage(), /^库级 random_page_cost 不是 1\.1：/u);
  assert.match(annPlanSettingMessage(), /plan-settings\.sql$/u);
  assert.match(annGapMessage(), /^存在「有 embedding 但影子列为空」的行：/u);
  assert.match(annPlanNotUsedMessage(0.9, 'plan'), /^计划未使用 idx_\*_embedding_ann：/u);
  assert.match(annPlanNotUsedMessage(0.9, 'plan'), /不要用会话级 SET enable_seqscan/u);
});

test('保存的修复动作 id 全部在动作表内', () => {
  const actions = new Set<string>(SETUP_FIX_ACTIONS);
  for (const action of [
    'create-ann-index',
    'create-ann-index-fast',
    'reindex-ann-invalid',
    'replay-plan-settings',
    'backfill-ann-columns',
    'rebuild-ann-columns',
    'backfill-embeddings',
    'rebuild-triggers',
  ]) {
    assert.ok(actions.has(action), `${action} 必须在 SETUP_FIX_ACTIONS 内`);
  }
});

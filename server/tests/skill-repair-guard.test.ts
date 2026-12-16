/**
 * v1.49.0 失败驱动 repair 确定性护栏单测（纯函数，无 DB / 无 LLM）：
 * 安全门三拒一过、编辑区块计数、超预算裁剪优先级、归因兜底、编辑预算三态。
 * 运行：node scripts/run-v123-tests.mjs skill-repair-guard.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SkillCardDraft } from '@shared/api.interface';
import {
  clipEdits,
  countEdits,
  editBudgetOf,
  parseAttribution,
  safetyGate,
} from '../modules/memory/skill-auto/skill-repair-guard';
import type { SkillAutogenParams } from '../modules/memory/skill-auto/skill-autogen.config';

function draft(overrides: Partial<SkillCardDraft> = {}): SkillCardDraft {
  const base: SkillCardDraft = {
    name: '日志排查',
    trigger: ['磁盘告警'],
    steps: [{ step: '收集日志' }, { step: '定位错误码' }],
    parameters: [{ name: 'timeRange', description: '时间窗' }],
    examples: ['磁盘满导致写入失败'],
    preconditions: [],
    preference: ['先看系统层'],
    antiPattern: ['直接重启'],
    verification: [],
    invalidators: [],
  };
  return { ...base, ...overrides };
}

test('安全门：步骤扩充且规则保留 → 通过', () => {
  const next = draft({
    steps: [{ step: '收集日志' }, { step: '定位错误码' }, { step: '核对变更' }],
    antiPattern: ['直接重启', '跳过备份'],
  });
  const gate = safetyGate(draft(), next);
  assert.equal(gate.passed, true);
  assert.equal(gate.reason, undefined);
});

test('安全门：旧卡有反模式而新卡清空 → 拒', () => {
  const gate = safetyGate(draft(), draft({ antiPattern: [] }));
  assert.equal(gate.passed, false);
  assert.ok((gate.reason ?? '').includes('反模式'));
});

test('安全门：受保护规则在新卡全部文本中丢失 → 拒', () => {
  const oldDraft = draft({
    antiPattern: ['操作前必须与用户确认再执行'],
    preference: ['不得泄露密钥'],
  });
  const next = draft({
    antiPattern: ['注意风险'],
    preference: [],
    steps: [{ step: '收集日志' }, { step: '定位错误码' }],
  });
  const gate = safetyGate(oldDraft, next);
  assert.equal(gate.passed, false);
  assert.ok((gate.reason ?? '').includes('受保护规则'));
});

test('安全门：受保护规则在步骤 onFail 中被保留（去空白子串命中）→ 通过', () => {
  const oldDraft = draft({ antiPattern: ['操作前必须与用户确认再执行'] });
  const next = draft({
    antiPattern: ['注意风险'],
    steps: [
      { step: '收集日志' },
      {
        step: '定位错误码',
        onFail: '操作前必须与用户确认再执行，不得擅自继续',
      },
    ],
  });
  assert.equal(safetyGate(oldDraft, next).passed, true);
});

test('安全门：新卡步骤数少于 2 → 拒', () => {
  const gate = safetyGate(draft(), draft({ steps: [{ step: '收集日志' }] }));
  assert.equal(gate.passed, false);
  assert.ok((gate.reason ?? '').includes('步骤数'));
});

test('countEdits：集合顺序变化不计编辑，内容变化每区块计 1', () => {
  const reordered = draft({
    trigger: ['磁盘告警'],
    preference: ['先看系统层'],
  });
  assert.equal(countEdits(draft(), reordered), 0);

  const stepChanged = draft({
    steps: [{ step: '收集日志' }, { step: '定位错误码', detail: '按时间倒序' }],
  });
  assert.equal(countEdits(draft(), stepChanged), 1);

  const multiChanged = draft({
    steps: [{ step: '收集日志' }, { step: '定位错误码', detail: '按时间倒序' }],
    trigger: ['磁盘告警', '写入失败'],
    parameters: [{ name: 'hostFilter' }],
  });
  assert.equal(countEdits(draft(), multiChanged), 3);
});

test('clipEdits：预算 1 保留 antiPattern 修改、回退 steps 与 trigger', () => {
  const oldDraft = draft();
  const next = draft({
    antiPattern: ['直接重启', '跳过备份'],
    steps: [{ step: '收集日志' }, { step: '定位错误码' }, { step: '核对变更' }],
    trigger: ['磁盘告警', '写入失败'],
  });
  const clipped = clipEdits(oldDraft, next, 1);
  assert.deepEqual(clipped.antiPattern, ['直接重启', '跳过备份']);
  assert.deepEqual(
    clipped.steps.map((step: { step: string }) => step.step),
    ['收集日志', '定位错误码'],
  );
  assert.deepEqual(clipped.trigger, ['磁盘告警']);
  assert.equal(clipped.name, next.name);
});

test('clipEdits：预算 2 优先保留 steps 与 trigger（优先于 parameters）', () => {
  const oldDraft = draft();
  const next = draft({
    steps: [{ step: '收集日志' }, { step: '定位错误码' }, { step: '核对变更' }],
    trigger: ['磁盘告警', '写入失败'],
    parameters: [{ name: 'hostFilter' }],
  });
  const clipped = clipEdits(oldDraft, next, 2);
  assert.equal(clipped.steps.length, 3);
  assert.deepEqual(clipped.trigger, ['磁盘告警', '写入失败']);
  assert.deepEqual(clipped.parameters, [{ name: 'timeRange', description: '时间窗' }]);
});

test('editBudgetOf：candidate 3 / active 1 / archived 0', () => {
  const params = {
    mode: 'auto',
    minCluster: 3,
    minSupport: 2,
    minGain: 0.02,
    toolCoverage: 0.5,
    resonance: 0.5,
    maxEpisodesPerRun: 6,
    scanWindow: 500,
    dailyExtract: 20,
    dailyRepair: 5,
    editBudgetCandidate: 3,
    editBudgetActive: 1,
    rejectCooldownDays: 30,
    repairFailThreshold: 2,
    inflightTtlMs: 600000,
  } satisfies SkillAutogenParams;
  assert.equal(editBudgetOf('candidate', params), 3);
  assert.equal(editBudgetOf('active', params), 1);
  assert.equal(editBudgetOf('archived', params), 0);
  assert.equal(editBudgetOf('unknown', params), 0);
});

test('parseAttribution：合法枚举原样返回，reason 截断', () => {
  const parsed = parseAttribution({
    type: 'param_stale',
    action: 'prune',
    reason: 'x'.repeat(400),
  });
  assert.equal(parsed.type, 'param_stale');
  assert.equal(parsed.action, 'prune');
  assert.equal(parsed.reason.length, 300);
});

test('parseAttribution：非法输出确定性兜底 step_wrong / reshape', () => {
  const parsed = parseAttribution({
    type: 'unknown_type',
    action: 'delete',
    reason: '归因不合法',
  });
  assert.equal(parsed.type, 'step_wrong');
  assert.equal(parsed.action, 'reshape');
  assert.equal(parsed.reason, '归因不合法');

  const empty = parseAttribution({});
  assert.equal(empty.type, 'step_wrong');
  assert.equal(empty.action, 'reshape');
  assert.equal(empty.reason, '');
});

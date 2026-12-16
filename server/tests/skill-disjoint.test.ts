/**
 * v1.50.0 步骤骨架零重合判定单测（纯函数，无 DB）：
 * supersede 确定性升格守卫的核心信号——六仓调研结论是退役/取代不交给 LLM 自由判，
 * stepsDisjoint 提供「做法互斥」的零 LLM 成本确定性判据（与 isRedundantDraft 同口径）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sharedStepCount,
  stepsDisjoint,
  type ExistingCardContent,
} from '../modules/memory/skill-auto/skill-draft.util';
import type { SkillCardDraft } from '@shared/api.interface';

function draftOf(steps: string[]): SkillCardDraft {
  return {
    name: '配置回滚',
    trigger: ['发布异常'],
    steps: steps.map((step) => ({ step })),
    parameters: [],
    examples: [],
    preconditions: [],
    preference: [],
    antiPattern: [],
    verification: [],
    invalidators: [],
  };
}

function existingOf(steps: string[]): ExistingCardContent {
  return { procedure: steps.map((step) => ({ step })) };
}

test('步骤完全互斥 → 零重合', () => {
  const draft = draftOf(['版本库检出上一稳定版', '热重载不重启', '指标验证恢复']);
  const existing = existingOf(['手工备份当前配置', '覆盖旧版文件', '重启服务']);
  assert.equal(stepsDisjoint(draft, existing), true);
});

test('部分步骤重合 → 不判互斥（共享部分说明是同族做法）', () => {
  const draft = draftOf(['导出拦截日志', '聚合规则ID', '等待策略生效再验证']);
  const existing = existingOf(['导出拦截日志', '按规则ID聚合', '加白名单验证']);
  assert.equal(stepsDisjoint(draft, existing), false);
});

test('全部步骤重合 → 不判互斥（那是 ignore 的领域）', () => {
  const draft = draftOf(['导出拦截日志', '按规则ID聚合']);
  const existing = existingOf(['导出拦截日志', '按规则ID聚合', '加白验证']);
  assert.equal(stepsDisjoint(draft, existing), false);
});

test('标点/大小写差异不影响重合判定（与 isRedundantDraft 同口径）', () => {
  const draft = draftOf(['导出拦截日志（近1小时）', '按规则ID聚合！']);
  const existing = existingOf(['导出拦截日志近1小时', '按规则id聚合']);
  assert.equal(stepsDisjoint(draft, existing), false);
});

test('草稿步骤为空 → 无证据不判互斥', () => {
  assert.equal(stepsDisjoint(draftOf([]), existingOf(['重启服务'])), false);
});

test('旧卡步骤为空 → 无证据不判互斥', () => {
  assert.equal(stepsDisjoint(draftOf(['热重载不重启']), existingOf([])), false);
});

test('共享步骤计数：部分重合只计较重合步数', () => {
  const draft = draftOf(['导出拦截日志', '聚合规则ID', '等待策略生效再验证']);
  const existing = existingOf(['导出拦截日志', '按规则ID聚合', '加白名单验证']);
  assert.equal(sharedStepCount(draft, existing), 1);
});

test('共享步骤计数：标点差异不影响重合（同口径）', () => {
  const draft = draftOf(['导出拦截日志（近1小时）', '按规则ID聚合！', '新收尾步']);
  const existing = existingOf(['导出拦截日志近1小时', '按规则id聚合']);
  assert.equal(sharedStepCount(draft, existing), 2);
});

test('共享步骤计数：零重合与空输入均为 0', () => {
  assert.equal(
    sharedStepCount(draftOf(['热重载']), existingOf(['重启服务'])),
    0,
  );
  assert.equal(sharedStepCount(draftOf([]), existingOf(['重启服务'])), 0);
  assert.equal(sharedStepCount(draftOf(['热重载']), existingOf([])), 0);
});

test('merge 升格条件组合：共享≥2 且占草稿过半', () => {
  const draft = draftOf(['导出日志', '聚合定位', '新验证步']);
  const existing = existingOf(['导出日志', '聚合定位', '旧验证步']);
  const shared = sharedStepCount(draft, existing);
  assert.equal(shared >= 2 && shared * 2 >= draft.steps.length, true);
  const partial = draftOf(['导出日志', '全新步一', '全新步二', '全新步三']);
  const s2 = sharedStepCount(partial, existing);
  assert.equal(s2 >= 2 && s2 * 2 >= partial.steps.length, false);
});
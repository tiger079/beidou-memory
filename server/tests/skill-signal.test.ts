/**
 * 技能卡自动生成 · episode 信号与指纹单测（纯函数，无 DB）：
 * ① rHumanOf 三轴加权与缺省；② episodeRewardOf 三档锚；
 * ③ backpropValues 手算对照；④ priorityOf 半衰；⑤ gainOf 收缩；
 * ⑥ seedEtaOf 下限；⑦ episodeFingerprint / draftFingerprint 归一与稳定性。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backpropValues,
  episodeRewardOf,
  gainOf,
  priorityOf,
  rHumanOf,
  seedEtaOf,
} from '../modules/memory/skill-auto/skill-signal.math';
import {
  draftFingerprint,
  episodeFingerprint,
} from '../modules/memory/skill-auto/skill-draft.util';
import type {
  EpisodeReward,
  SkillCardDraft,
  TaskEpisodeStep,
} from '@shared/api.interface';

const close = (actual: number, expected: number): void => {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `期望 ${expected}，实际 ${actual}`,
  );
};

/** 断言非 null 后取值（避免 as 断言） */
const rHuman = (reward: EpisodeReward | null | undefined): number => {
  const value = rHumanOf(reward);
  assert.equal(value === null, false);
  return value ?? 0;
};

test('rHumanOf：三轴按 0.45/0.3/0.25 加权，缺失轴取 0.5 中性', () => {
  close(rHuman({ goalAchievement: 1, processQuality: 1, userSatisfaction: 1 }), 1);
  assert.equal(rHumanOf({ goalAchievement: 0, processQuality: 0, userSatisfaction: 0 }), 0);
  close(rHuman({ goalAchievement: 1 }), 0.45 + 0.15 + 0.125);
  close(rHuman({ processQuality: 1 }), 0.3 + 0.225 + 0.125);
});

test('rHumanOf：奖励缺失或无任何轴返回 null，越界值被 clamp', () => {
  assert.equal(rHumanOf(null), null);
  assert.equal(rHumanOf(undefined), null);
  assert.equal(rHumanOf({}), null);
  close(rHuman({ goalAchievement: 2, processQuality: 2, userSatisfaction: 2 }), 1);
});

test('episodeRewardOf：显式三轴优先，否则按 outcome 给确定性锚', () => {
  close(episodeRewardOf({ userSatisfaction: 0.2 }, 'success'), 0.25 * 0.2 + 0.5 * 0.75);
  assert.equal(episodeRewardOf(undefined, 'success'), 0.8);
  assert.equal(episodeRewardOf(null, 'failure'), 0.2);
  assert.equal(episodeRewardOf({}, 'unknown'), 0.5);
});

test('backpropValues：2 步 ok=[true,false] R=0.8 → V2=0.16、V1=0.6688', () => {
  const steps: TaskEpisodeStep[] = [
    { obs: '读日志', action: '筛查 F1020 日志', ok: true },
    { obs: '未见异常', action: '输出结论', ok: false },
  ];
  const values = backpropValues(steps, 0.8);
  assert.equal(values.length, 2);
  close(values[1], 0.2 * 0.8);
  close(values[0], 0.8 * 0.8 + 0.2 * 0.9 * 0.16);
  close(values[0], 0.6688);
});

test('backpropValues：ok 缺省按失败权重 0.2，单步退化为 α·R', () => {
  close(backpropValues([{ obs: '', action: '单步' }], 1)[0], 0.2);
  assert.deepEqual(backpropValues([], 0.8), []);
});

test('priorityOf：半衰期 30 天，负数 V 归零，未来时间不放大', () => {
  const now = new Date('2026-12-08T00:00:00.000Z');
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
  close(priorityOf(1, now, now), 1);
  close(priorityOf(1, thirtyDaysAgo, now), 0.5);
  close(priorityOf(-0.4, now, now), 0);
  close(priorityOf(1, new Date(now.getTime() + 86400000), now), 1);
});

test('gainOf：without 向 0.5 做 pseudocount=5 收缩，空 with 返回 0', () => {
  assert.equal(gainOf([], [0.9, 0.9]), 0);
  close(gainOf([0.8], []), 0.8 - 0.5);
  close(gainOf([0.8], [0.2]), 0.8 - (0.2 + 0.5 * 5) / 6);
});

test('seedEtaOf：下限抬到检索门槛，满增益满支撑取 1', () => {
  assert.equal(seedEtaOf(0, 0, 2, 0.5), 0.5);
  assert.equal(seedEtaOf(-1, 0, 2, 0.5), 0.5);
  assert.equal(seedEtaOf(1, 2, 2, 0.5), 1);
  close(seedEtaOf(0.5, 1, 2, 0.5), 0.5 * 0.5 + 0.5 * 0.5);
});

test('episodeFingerprint：同输入同 hash，goal 大小写/空白归一，步骤顺序敏感', () => {
  const a = episodeFingerprint('bank-1', '排查 F1020 出口链路', [
    { action: 'SSH 登录' },
    { action: '查 会话表' },
  ]);
  const b = episodeFingerprint('bank-1', '  排查   F1020 出口链路 ', [
    { action: 'ssh 登录' },
    { action: '查 会话表' },
  ]);
  const reordered = episodeFingerprint('bank-1', '排查 F1020 出口链路', [
    { action: '查 会话表' },
    { action: 'SSH 登录' },
  ]);
  const otherBank = episodeFingerprint('bank-2', '排查 F1020 出口链路', [
    { action: 'SSH 登录' },
    { action: '查 会话表' },
  ]);
  assert.equal(a, b);
  assert.notEqual(a, reordered);
  assert.notEqual(a, otherBank);
  assert.equal(a.length, 64);
});

const BASE_DRAFT: SkillCardDraft = {
  name: '防火墙会话排查',
  trigger: ['用户反馈出口异常', '会话表无记录'],
  steps: [
    { step: 'SSH 登录巡检机' },
    { step: '查询会话表' },
    { step: '导出异常会话' },
  ],
  parameters: [{ name: '源 IP' }],
  examples: ['示例：出口丢包'],
  preconditions: ['拥有巡检机账号'],
  preference: ['先看会话表'],
  antiPattern: ['直接重启防火墙'],
  verification: [{ type: 'manual', content: '确认会话回收' }],
  invalidators: ['会话表无该字段'],
};

const draftWith = (over: Partial<SkillCardDraft>): SkillCardDraft => ({
  ...BASE_DRAFT,
  ...over,
});

test('draftFingerprint：名称大小写/空白归一，trigger 顺序无关', () => {
  const base = draftFingerprint('bank-1', BASE_DRAFT);
  const renamed = draftFingerprint(
    'bank-1',
    draftWith({ name: '  防火墙会话排查  ' }),
  );
  const upper = draftFingerprint(
    'bank-1',
    draftWith({ name: 'FIREWALL  Session' }),
  );
  const lower = draftFingerprint(
    'bank-1',
    draftWith({ name: 'firewall session' }),
  );
  const triggerReordered = draftFingerprint(
    'bank-1',
    draftWith({ trigger: ['会话表无记录', '用户反馈出口异常'] }),
  );
  assert.equal(base, renamed);
  assert.equal(upper, lower);
  assert.equal(base, triggerReordered);
  assert.equal(base.length, 64);
});

test('draftFingerprint：步骤顺序与步骤文本敏感', () => {
  const base = draftFingerprint('bank-1', BASE_DRAFT);
  const reordered = draftFingerprint(
    'bank-1',
    draftWith({ steps: [{ step: '查询会话表' }, { step: 'SSH 登录巡检机' }] }),
  );
  const rewritten = draftFingerprint(
    'bank-1',
    draftWith({ steps: [{ step: 'SSH 登录巡检机' }, { step: '查询会话明细' }] }),
  );
  assert.notEqual(base, reordered);
  assert.notEqual(base, rewritten);
});

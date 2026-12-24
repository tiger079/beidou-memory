/**
 * 技能卡自动生成 · 等价强化确定性判等单测（纯函数，无 DB）：
 * 分类器在措辞有差异时倾向判 merge，实测草稿步骤与旧卡逐字相同仍被判「信息互补」，
 * ignore 分支因此不可达。isRedundantDraft 提供零 LLM 成本的覆盖判等兜底。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isRedundantDraft,
  type ExistingCardContent,
} from '../modules/memory/skill-auto/skill-draft.util';
import type { SkillCardDraft } from '@shared/api.interface';

function draftOf(overrides: Partial<SkillCardDraft> = {}): SkillCardDraft {
  return {
    name: '拦截日志排障',
    trigger: ['防火墙拦截告警'],
    steps: [{ step: '导出近1小时拦截日志' }],
    parameters: [],
    examples: [],
    preconditions: [],
    preference: [],
    antiPattern: [],
    verification: [],
    invalidators: [],
    ...overrides,
  };
}

function existingOf(
  overrides: Partial<ExistingCardContent> = {},
): ExistingCardContent {
  return {
    procedure: [
      { step: '导出近1小时拦截日志' },
      { step: '按规则ID聚合命中源IP' },
      { step: '加白后等待生效并复测' },
    ],
    ...overrides,
  };
}

test('草稿步骤全部被旧卡覆盖且不多于旧卡 → 判等价', () => {
  const draft = draftOf({
    steps: [
      { step: '导出近1小时拦截日志' },
      { step: '按规则ID聚合命中源IP' },
    ],
  });
  assert.equal(isRedundantDraft(draft, existingOf()), true);
});

test('标点与空白差异不影响判等', () => {
  const draft = draftOf({
    steps: [{ step: '导出近1小时拦截日志！' }, { step: '按规则 ID 聚合命中源IP' }],
  });
  assert.equal(isRedundantDraft(draft, existingOf()), true);
});

test('草稿步骤数多于旧卡 → 不算等价（有新步骤）', () => {
  const draft = draftOf({
    steps: [
      { step: '导出近1小时拦截日志' },
      { step: '按规则ID聚合命中源IP' },
      { step: '加白后等待生效并复测' },
      { step: '新增一步：回写工单' },
    ],
  });
  assert.equal(isRedundantDraft(draft, existingOf()), false);
});

test('草稿含旧卡没有的步骤 → 不算等价', () => {
  const draft = draftOf({ steps: [{ step: '导出近1小时拦截日志' }, { step: '回写工单' }] });
  assert.equal(isRedundantDraft(draft, existingOf()), false);
});

test('参数/示例/反模式措辞差异不阻断判等（只看步骤骨架）', () => {
  const draft = draftOf({
    steps: [{ step: '导出近1小时拦截日志' }],
    parameters: [{ name: '时间范围' }],
    examples: ['同输入重抽时示例措辞会变'],
    antiPattern: [],
  });
  assert.equal(isRedundantDraft(draft, existingOf()), true);
});

test('草稿无步骤时不判等价（交给 LLM 判定）', () => {
  assert.equal(isRedundantDraft(draftOf({ steps: [] }), existingOf()), false);
});

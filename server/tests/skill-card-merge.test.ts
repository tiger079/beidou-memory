/**
 * v1.48.0 技能卡总结融合单测：LLM 输出解析防丢失守卫 + 前像历史限长。
 * 运行：node scripts/run-v123-tests.mjs skill-card-merge.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSkillMergeInput,
  parseMergedSkillCard,
  rowToMergeContent,
} from '../modules/memory/skill-card-merge';
import {
  appendSkillCardHistory,
  captureSkillCardSnapshot,
  coerceSkillCardHistory,
  SKILL_HISTORY_LIMIT,
} from '../modules/memory/skill-card-history';

const oldContent = {
  invocationGuide: '旧版指南：日志排查入口',
  procedure: [{ step: '收集日志' }, { step: '定位错误码', detail: '按时间倒序' }],
  parameters: [{ name: 'timeRange', description: '时间窗' }],
  examples: ['旧示例：磁盘满导致写入失败'],
  decisionGuidance: { preference: ['先看系统层'], antiPattern: ['直接重启'] },
};

const validMerged = {
  invocationGuide: '融合指南：日志排查入口（含新版补充）',
  procedure: [
    { step: '收集日志' },
    { step: '定位错误码', detail: '按时间倒序' },
    { step: '核对变更记录' },
  ],
  parameters: [
    { name: 'timeRange', description: '时间窗（新版描述）' },
    { name: 'hostFilter', description: '主机过滤' },
  ],
  examples: ['旧示例：磁盘满导致写入失败', '新示例：证书过期'],
  decisionGuidance: {
    preference: ['先看系统层', '再查变更'],
    antiPattern: ['直接重启'],
  },
};

test('合法融合输出：并集保留旧参数与旧示例 → 通过', () => {
  const parsed = parseMergedSkillCard(validMerged, oldContent);
  assert.ok(parsed !== null);
  assert.equal(parsed.procedure.length, 3);
  assert.equal(parsed.parameters.length, 2);
});

test('防丢失守卫：旧版独有参数消失 → null（降级覆盖）', () => {
  const lost = {
    ...validMerged,
    parameters: [{ name: 'hostFilter' }],
  };
  assert.equal(parseMergedSkillCard(lost, oldContent), null);
});

test('防丢失守卫：旧示例逐字消失 → null', () => {
  const lost = { ...validMerged, examples: ['新示例：证书过期'] };
  assert.equal(parseMergedSkillCard(lost, oldContent), null);
});

test('退化输出：旧卡有内容而融合结果全空 → null', () => {
  const empty = {
    invocationGuide: '',
    procedure: [],
    parameters: [],
    examples: [],
    decisionGuidance: { preference: [], antiPattern: [] },
  };
  assert.equal(parseMergedSkillCard(empty, oldContent), null);
});

test('结构非法：非对象 / null / 数组 → null', () => {
  assert.equal(parseMergedSkillCard(null, oldContent), null);
  assert.equal(parseMergedSkillCard('text', oldContent), null);
  assert.equal(parseMergedSkillCard([], oldContent), null);
});

test('旧卡全空时不做防丢失校验（首次补充内容直接采纳）', () => {
  const emptyOld = {
    invocationGuide: null,
    procedure: [],
    parameters: [],
    examples: [],
    decisionGuidance: null,
  };
  const parsed = parseMergedSkillCard(
    { invocationGuide: '新指南', procedure: [], parameters: [], examples: [] },
    emptyOld,
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.invocationGuide, '新指南');
});

test('对照输入：含【旧版】【新版】标记且超长截断', () => {
  const incoming = { ...oldContent, invocationGuide: '新版指南' };
  const text = buildSkillMergeInput(oldContent, incoming);
  assert.ok(text.includes('【旧版】'));
  assert.ok(text.includes('【新版】'));
  const huge = {
    ...oldContent,
    invocationGuide: 'x'.repeat(20000),
  };
  const clipped = buildSkillMergeInput(huge, incoming);
  assert.ok(clipped.includes('截断'));
  assert.ok(clipped.length < 14000);
});

test('行投影 → 融合输入：examples 只收字符串，procedure/parameters 走读库序列化', () => {
  const row = {
    version: 3,
    invocationGuide: '指南',
    procedureJson: [{ step: 'A' }, { bad: true }],
    parametersJson: [{ name: 'p1' }],
    examplesJson: ['e1', 42],
    decisionGuidanceJson: { preference: ['x'], antiPattern: [] },
  };
  const content = rowToMergeContent(row);
  assert.equal(content.procedure.length, 1);
  assert.deepEqual(content.examples, ['e1']);
  assert.equal(content.parameters[0].name, 'p1');
});

test('前像历史：最新在前、限长 20、非法条目丢弃', () => {
  const row = {
    version: 1,
    invocationGuide: 'v1 指南',
    procedureJson: [],
    parametersJson: [],
    examplesJson: [],
    decisionGuidanceJson: null,
  };
  let history = [];
  for (let i = 0; i < 25; i += 1) {
    history = appendSkillCardHistory(
      history,
      captureSkillCardSnapshot({ ...row, version: i + 1 }, 'merge'),
    );
  }
  assert.equal(history.length, SKILL_HISTORY_LIMIT);
  assert.equal(history[0].version, 25);
  assert.equal(history[0].reason, 'merge');
  const dirty = coerceSkillCardHistory([
    { version: 2, capturedAt: '2026-12-07T00:00:00Z', reason: 'restore' },
    { version: 'bad' },
    null,
    { version: 1, capturedAt: 'x', reason: 'unknown' },
  ]);
  assert.equal(dirty.length, 1);
  assert.equal(dirty[0].reason, 'restore');
});

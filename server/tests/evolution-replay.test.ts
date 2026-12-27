/**
 * 可验证自我进化闭环纯函数单测（v1.96.0）：
 * 回放 η 与 trial 公式一致、archive/restore 裁决门禁、红线保护、消融裁判、
 * 接受后回滚阈值（η 跌幅 / 通过率）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAblationCard,
  cardTextTokens,
  evaluateArchiveTrial,
  evaluateRestoreTrial,
  evaluateRollbackTrigger,
  hashSnapshot,
  parseTrialRecords,
  replayEta,
  type TrialRecord,
} from '../modules/memory/evolution/evolution-replay';
import type { SkillCardSnapshot } from '../modules/memory/evolution/skill-card-snapshot';

const snapshotOf = (
  overrides: Partial<SkillCardSnapshot> = {},
): SkillCardSnapshot => ({
  version: 1,
  status: 'candidate',
  eta: 0.5,
  trialsAttempted: 0,
  trialsPassed: 0,
  invocationGuide: '先确认目标状态，再执行，再验收',
  procedure: [{ step: '检查输入', detail: '只读核对' }],
  parameters: [{ name: 'target', description: '目标对象' }],
  examples: ['示例一'],
  decisionGuidance: { preference: ['先验证'], antiPattern: ['直接删库'] },
  trigger: ['任务触发'],
  context: null,
  io: null,
  preconditions: [],
  verification: [],
  evidence: null,
  invalidators: [],
  origin: 'auto',
  ...overrides,
});

const recordsOf = (outcomes: Array<'pass' | 'fail'>): TrialRecord[] =>
  outcomes.map((outcome, index) => ({
    outcome,
    occurredAt: new Date(2026, 0, index + 1).toISOString(),
    createdAt: new Date(2026, 0, index + 1).toISOString(),
  }));

test('parseTrialRecords：只收 trial 且 outcome 合法的记录，按发生时间升序', () => {
  const parsed = parseTrialRecords([
    {
      eventType: 'trial',
      payloadJson: {
        outcome: 'fail',
        occurredAt: '2026-01-02T00:00:00.000Z',
      },
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
    },
    {
      eventType: 'trial',
      payloadJson: {
        outcome: 'pass',
        occurredAt: '2026-01-01T00:00:00.000Z',
      },
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    },
    {
      eventType: 'archived',
      payloadJson: { outcome: 'pass' },
      createdAt: new Date('2026-01-04T00:00:00.000Z'),
    },
    {
      eventType: 'trial',
      payloadJson: { outcome: 'unknown' },
      createdAt: new Date('2026-01-05T00:00:00.000Z'),
    },
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].outcome, 'pass');
  assert.equal(parsed[1].outcome, 'fail');
});

test('replayEta：与 foldEta 同一公式（pass→fail：0.5 → 0.75 → 0.5）', () => {
  const replay = replayEta(recordsOf(['pass', 'fail']), 0.5);
  assert.equal(replay.attempts, 2);
  assert.equal(replay.passes, 1);
  assert.equal(Number(replay.eta.toFixed(6)), 0.5);
  assert.equal(replay.passRate, 0.5);
  assert.equal(replay.last5PassRate, 0.5);
});

test('hashSnapshot：键序无关、内容变化即变（基线/候选是否有改动的判据）', () => {
  const a = snapshotOf();
  const b = snapshotOf();
  assert.equal(hashSnapshot(a), hashSnapshot(b));
  const c = snapshotOf({ invocationGuide: '改过的指引' });
  assert.notEqual(hashSnapshot(a), hashSnapshot(c));
});

test('archive 裁决：零成功 + η 达标 + 有 token 收益 → 接受', () => {
  const baseline = snapshotOf({
    eta: 0.2,
    trialsAttempted: 3,
    trialsPassed: 0,
  });
  const candidate = { ...baseline, status: 'archived' as const };
  const verdict = evaluateArchiveTrial({
    baseline,
    candidate,
    trials: recordsOf(['fail', 'fail', 'fail']),
    prediction: {},
    defaultMaxEta: 0.25,
  });
  assert.equal(verdict.accepted, true);
  assert.ok(verdict.reasons.includes('retire_candidate_confirmed'));
  assert.ok(Number(verdict.measuredDelta.tokensSaved) > 0);
  assert.equal(verdict.measuredDelta.salvageHits, 0);
});

test('archive 裁决：有成功挽救记录 → 拒绝并写明原因', () => {
  const baseline = snapshotOf({
    eta: 0.4,
    trialsAttempted: 3,
    trialsPassed: 1,
  });
  const verdict = evaluateArchiveTrial({
    baseline,
    candidate: { ...baseline, status: 'archived' },
    trials: recordsOf(['fail', 'pass', 'fail']),
    prediction: {},
    defaultMaxEta: 0.25,
  });
  assert.equal(verdict.accepted, false);
  assert.ok(
    verdict.reasons.some((reason: string) =>
      reason.startsWith('has_salvage_evidence'),
    ),
  );
});

test('archive 裁决：样本不足或 η 高于阈值均拒绝', () => {
  const few = evaluateArchiveTrial({
    baseline: snapshotOf({ eta: 0.5, trialsAttempted: 1, trialsPassed: 0 }),
    candidate: snapshotOf({ status: 'archived' }),
    trials: recordsOf(['fail']),
    prediction: {},
    defaultMaxEta: 0.25,
  });
  assert.equal(few.accepted, false);
  assert.ok(
    few.reasons.some((reason: string) =>
      reason.startsWith('insufficient_trials'),
    ),
  );

  const highEta = evaluateArchiveTrial({
    baseline: snapshotOf({ eta: 0.45, trialsAttempted: 2, trialsPassed: 0 }),
    candidate: snapshotOf({ status: 'archived' }),
    trials: [],
    prediction: { minTrials: 2 },
    defaultMaxEta: 0.25,
  });
  assert.equal(highEta.accepted, false);
  assert.ok(
    highEta.reasons.some((reason: string) =>
      reason.startsWith('eta_above_threshold'),
    ),
  );
});

test('restore_version 裁决：候选更小且非空 → 接受；变大则拒绝', () => {
  const baseline = snapshotOf({
    invocationGuide: '一段很长的调用指引，'.repeat(10),
    procedure: [{ step: '步骤一', detail: '细节说明'.repeat(5) }],
  });
  const candidate = snapshotOf({
    invocationGuide: '短指引',
    procedure: [{ step: '步骤一' }],
  });
  const accepted = evaluateRestoreTrial({
    baseline,
    candidate,
    baselineHash: 'a',
    candidateHash: 'b',
    prediction: {},
  });
  assert.equal(accepted.accepted, true);
  assert.ok(accepted.reasons.includes('content_restored'));
  assert.ok(Number(accepted.measuredDelta.tokenDelta) > 0);

  const rejected = evaluateRestoreTrial({
    baseline: candidate,
    candidate: baseline,
    baselineHash: 'b',
    candidateHash: 'a',
    prediction: {},
  });
  assert.equal(rejected.accepted, false);
  assert.ok(
    rejected.reasons.some((reason: string) =>
      reason.startsWith('token_increase'),
    ),
  );
});

test('restore_version 裁决：未达可证伪预测或内容未变均拒绝', () => {
  const baseline = snapshotOf({
    invocationGuide: '一段很长的调用指引，'.repeat(10),
  });
  const candidate = snapshotOf({ invocationGuide: '短指引' });
  const unmet = evaluateRestoreTrial({
    baseline,
    candidate,
    baselineHash: 'a',
    candidateHash: 'b',
    prediction: { minTokenReductionPct: 99 },
  });
  assert.equal(unmet.accepted, false);
  assert.ok(
    unmet.reasons.some((reason: string) =>
      reason.startsWith('token_reduction_unmet'),
    ),
  );

  const unchanged = evaluateRestoreTrial({
    baseline,
    candidate: baseline,
    baselineHash: 'same',
    candidateHash: 'same',
    prediction: {},
  });
  assert.equal(unchanged.accepted, false);
  assert.ok(unchanged.reasons.includes('no_content_change'));
});

test('rollback 阈值：新试验不足不触发；η 跌幅超阈值触发；通过率低于阈值触发', () => {
  assert.equal(
    evaluateRollbackTrigger({
      thresholds: { maxEtaDrop: 0.2, minNewTrials: 2 },
      baselineEta: 0.8,
      currentEta: 0.2,
      newTrials: 1,
      newPassed: 0,
    }).triggered,
    false,
  );
  const etaDrop = evaluateRollbackTrigger({
    thresholds: { maxEtaDrop: 0.2, minNewTrials: 2 },
    baselineEta: 0.8,
    currentEta: 0.4,
    newTrials: 2,
    newPassed: 1,
  });
  assert.equal(etaDrop.triggered, true);
  assert.ok(
    etaDrop.reasons.some((reason: string) =>
      reason.startsWith('eta_drop'),
    ),
  );
  const passRate = evaluateRollbackTrigger({
    thresholds: { maxEtaDrop: 0.9, minNewTrials: 2, minPassRate: 0.6 },
    baselineEta: 0.8,
    currentEta: 0.7,
    newTrials: 2,
    newPassed: 0,
  });
  assert.equal(passRate.triggered, true);
  assert.ok(
    passRate.reasons.some((reason: string) =>
      reason.startsWith('pass_rate_below_threshold'),
    ),
  );
});

test('消融裁判：人工卡红线保护；自动卡 3 次全败建议退役；有成功保留', () => {
  const manual = buildAblationCard({
    skillCardId: 'm',
    name: '人工卡',
    status: 'active',
    snapshot: snapshotOf({ origin: 'manual', eta: 0.9 }),
    trials: recordsOf(['pass', 'pass']),
  });
  assert.equal(manual.verdict, 'protected_redline');
  assert.equal(manual.protectedRedline, true);

  const failing = buildAblationCard({
    skillCardId: 'f',
    name: '全败卡',
    status: 'candidate',
    snapshot: snapshotOf({ origin: 'auto', eta: 0.2 }),
    trials: recordsOf(['fail', 'fail', 'fail']),
  });
  assert.equal(failing.verdict, 'retire_candidate');
  assert.equal(failing.trialsAttempted, 3);
  assert.equal(failing.salvageHits, 0);

  const helpful = buildAblationCard({
    skillCardId: 'h',
    name: '有用卡',
    status: 'active',
    snapshot: snapshotOf({ origin: 'auto', eta: 0.8 }),
    trials: recordsOf(['pass', 'pass', 'fail']),
  });
  assert.equal(helpful.verdict, 'keep');
  assert.equal(helpful.salvageHits, 2);
  assert.ok(helpful.salvagePer1kTok > 0);
});

test('cardTextTokens：忽略空内容、随正文增长单调上升', () => {
  const empty = cardTextTokens(
    snapshotOf({
      invocationGuide: null,
      procedure: [],
      parameters: [],
      examples: [],
      decisionGuidance: null,
    }),
  );
  assert.equal(empty, 0);
  const small = cardTextTokens(snapshotOf());
  const big = cardTextTokens(
    snapshotOf({ invocationGuide: '很长的指引。'.repeat(20) }),
  );
  assert.ok(small > 0);
  assert.ok(big > small);
});

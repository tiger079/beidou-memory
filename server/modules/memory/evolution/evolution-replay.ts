/**
 * 可验证自我进化闭环的纯函数（借鉴 cortico-self-evo 的预注册账本 / 反事实回放 /
 * 消融裁判 / 自动回滚阈值）：
 * - 回放：用 skill_events 的 trial 历史按 foldEta 同公式重算 η 轨迹
 * - 消融：按卡片文本 token × 试验暴露估算 salvagePer1kTok，给出退役建议
 * - 裁决：archive / restore_version 的确定性接受/拒绝理由与实测差值
 * - 回滚：接受后新试验的 η 跌幅 / 通过率触发自动回滚
 * 这里没有任何 LLM 调用；所有输出可复现，便于单测与审计。
 */
import { createHash } from 'node:crypto';
import type {
  EvolutionAblationCard,
  EvolutionRollbackThresholds,
  SkillCardDecisionGuidance,
  SkillCardStatus,
} from '@shared/api.interface';
import { clamp01 } from '../skill-lifecycle.config';
import { estimateTokens } from '../usage-metrics.service';
import type { SkillCardSnapshot } from './skill-card-snapshot';

export interface TrialEventLike {
  eventType: string;
  payloadJson: unknown;
  createdAt: Date | string;
}

export interface TrialRecord {
  outcome: 'pass' | 'fail';
  occurredAt: string;
  createdAt: string;
}

export interface EtaReplay {
  attempts: number;
  passes: number;
  eta: number;
  passRate: number;
  last5PassRate: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item: unknown) => stableStringify(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key: string) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}

/** 规范化 JSON 的 sha256（基线 / 候选快照哈希，判定是否有实际改动） */
export function hashSnapshot(snapshot: SkillCardSnapshot): string {
  return createHash('sha256').update(stableStringify(snapshot)).digest('hex');
}

/** 只取 trial 事件并按发生时间升序排列（与 foldEta 的累积顺序一致） */
export function parseTrialRecords(events: TrialEventLike[]): TrialRecord[] {
  const out: TrialRecord[] = [];
  for (const ev of events) {
    if (ev.eventType !== 'trial') continue;
    const payload = asRecord(ev.payloadJson);
    if (payload === null) continue;
    const outcome = payload.outcome;
    if (outcome !== 'pass' && outcome !== 'fail') continue;
    const occurredAt =
      typeof payload.occurredAt === 'string' ? payload.occurredAt : '';
    const createdAt =
      typeof ev.createdAt === 'string' ? ev.createdAt : ev.createdAt.toISOString();
    out.push({ outcome, occurredAt, createdAt });
  }
  return out.sort((a: TrialRecord, b: TrialRecord) => {
    const ka = a.occurredAt || a.createdAt;
    const kb = b.occurredAt || b.createdAt;
    return ka.localeCompare(kb) || a.createdAt.localeCompare(b.createdAt);
  });
}

/** 重放 η 轨迹：与 SkillLifecycleService.applyTrial 的 foldEta 同一公式 */
export function replayEta(records: TrialRecord[], startEta = 0.5): EtaReplay {
  let eta = clamp01(startEta);
  let attempts = 0;
  let passes = 0;
  for (const record of records) {
    const oldTrials = attempts;
    const oldPassed = passes;
    const newPassed = passes + (record.outcome === 'pass' ? 1 : 0);
    const newTrials = attempts + 1;
    const priorEta = clamp01(eta * (1 + oldTrials) - oldPassed);
    eta = clamp01((priorEta + newPassed) / (1 + newTrials));
    attempts = newTrials;
    passes = newPassed;
  }
  const last5 = records.slice(-5);
  const last5PassRate =
    last5.length === 0
      ? 0
      : last5.filter((r: TrialRecord) => r.outcome === 'pass').length /
        last5.length;
  return {
    attempts,
    passes,
    eta,
    passRate: attempts === 0 ? 0 : passes / attempts,
    last5PassRate,
  };
}

function guidanceText(guidance: SkillCardDecisionGuidance | null): string[] {
  if (guidance === null) return [];
  return [...guidance.preference, ...guidance.antiPattern];
}

/** 技能卡正文的 token 估算（与 usage-metrics 同口径 estimateTokens） */
export function cardTextTokens(snapshot: SkillCardSnapshot): number {
  const parts: string[] = [];
  if (snapshot.invocationGuide) parts.push(snapshot.invocationGuide);
  for (const step of snapshot.procedure) {
    parts.push(`${step.step}${step.detail ? ` ${step.detail}` : ''}`);
  }
  for (const param of snapshot.parameters) {
    parts.push(`${param.name}${param.description ? ` ${param.description}` : ''}`);
  }
  if (snapshot.examples.length > 0) {
    try {
      parts.push(JSON.stringify(snapshot.examples));
    } catch {
      // 忽略不可序列化的示例
    }
  }
  parts.push(...guidanceText(snapshot.decisionGuidance));
  for (const item of snapshot.verification) {
    parts.push(`${item.type} ${item.content ?? ''}`);
  }
  return estimateTokens(parts.join('\n'));
}

function hasCardContent(snapshot: SkillCardSnapshot): boolean {
  return (
    (snapshot.invocationGuide ?? '').trim().length > 0 ||
    snapshot.procedure.length > 0 ||
    snapshot.parameters.length > 0 ||
    snapshot.examples.length > 0 ||
    snapshot.decisionGuidance !== null
  );
}

function numberField(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function boolField(
  record: Record<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  const value = record[key];
  return typeof value === 'boolean' ? value : fallback;
}

export interface EvolutionVerdict {
  accepted: boolean;
  reasons: string[];
  measuredDelta: Record<string, unknown>;
}

/** archive 动作的回放裁决：历史试验零成功 + η 低于阈值 + 有 token 收益才允许退役 */
export function evaluateArchiveTrial(input: {
  baseline: SkillCardSnapshot;
  candidate: SkillCardSnapshot;
  trials: TrialRecord[];
  prediction: Record<string, unknown>;
  defaultMaxEta: number;
}): EvolutionVerdict {
  const replay = replayEta(input.trials, 0.5);
  const useReplay = replay.attempts > 0;
  const attempts = useReplay ? replay.attempts : input.baseline.trialsAttempted;
  const passes = useReplay ? replay.passes : input.baseline.trialsPassed;
  const eta = useReplay ? replay.eta : input.baseline.eta;
  const minTrials = Math.max(0, Math.floor(numberField(input.prediction, 'minTrials') ?? 2));
  const maxEta = numberField(input.prediction, 'maxEta') ?? input.defaultMaxEta;
  const requireZeroPass = boolField(input.prediction, 'requireZeroPass', true);
  const estTokens = cardTextTokens(input.baseline);
  const exposures = Math.max(attempts, 1);
  const tokensSaved = estTokens * exposures;
  const salvagePer1kTok =
    tokensSaved > 0 ? Number(((passes / tokensSaved) * 1000).toFixed(2)) : 0;

  const reasons: string[] = [];
  if (attempts < minTrials) {
    reasons.push(`insufficient_trials:${attempts}<${minTrials}`);
  }
  if (requireZeroPass && passes > 0) {
    reasons.push(`has_salvage_evidence:${passes}`);
  }
  if (eta > maxEta) {
    reasons.push(`eta_above_threshold:${eta.toFixed(4)}>${maxEta}`);
  }
  if (tokensSaved <= 0) {
    reasons.push('no_token_savings');
  }
  const accepted = reasons.length === 0;
  if (accepted) {
    reasons.push('retire_candidate_confirmed');
    reasons.push('replay_zero_salvage');
    reasons.push('eta_below_threshold');
  }
  return {
    accepted,
    reasons,
    measuredDelta: {
      action: 'archive',
      replayAttempts: attempts,
      replayPasses: passes,
      replayEta: Number(eta.toFixed(4)),
      baselineEta: input.baseline.eta,
      baselineTrials: input.baseline.trialsAttempted,
      baselinePassed: input.baseline.trialsPassed,
      salvageHits: passes,
      estTokens,
      exposures,
      tokensSaved,
      salvagePer1kTok,
      candidateStatus: input.candidate.status,
    },
  };
}

/** restore_version 动作的静态门禁：内容有变化、非空、token 不增且满足可证伪预测 */
export function evaluateRestoreTrial(input: {
  baseline: SkillCardSnapshot;
  candidate: SkillCardSnapshot;
  baselineHash: string;
  candidateHash: string;
  prediction: Record<string, unknown>;
}): EvolutionVerdict {
  const baselineTokens = cardTextTokens(input.baseline);
  const candidateTokens = cardTextTokens(input.candidate);
  const tokenDelta = baselineTokens - candidateTokens;
  const tokenReductionPct =
    baselineTokens > 0
      ? Number(((tokenDelta / baselineTokens) * 100).toFixed(2))
      : candidateTokens === 0
        ? 100
        : 0;
  const requireNoIncrease = boolField(input.prediction, 'requireTokenNoIncrease', true);
  const minReduction = numberField(input.prediction, 'minTokenReductionPct');

  const reasons: string[] = [];
  if (!hasCardContent(input.candidate)) reasons.push('candidate_empty');
  if (input.baselineHash === input.candidateHash) reasons.push('no_content_change');
  if (requireNoIncrease && candidateTokens > baselineTokens) {
    reasons.push(`token_increase:${candidateTokens}>${baselineTokens}`);
  }
  if (minReduction !== undefined && tokenReductionPct < minReduction) {
    reasons.push(`token_reduction_unmet:${tokenReductionPct}<${minReduction}`);
  }
  const accepted = reasons.length === 0;
  if (accepted) {
    reasons.push('content_restored');
    reasons.push('token_budget_ok');
  }
  return {
    accepted,
    reasons,
    measuredDelta: {
      action: 'restore_version',
      baselineTokens,
      candidateTokens,
      tokenDelta,
      tokenReductionPct,
      restoredFromVersion: input.candidate.restoredFromVersion ?? null,
    },
  };
}

/** 接受后回滚阈值判定：新试验数达标后，η 跌幅或通过率跌破阈值即触发 */
export function evaluateRollbackTrigger(input: {
  thresholds: EvolutionRollbackThresholds;
  baselineEta: number;
  currentEta: number;
  newTrials: number;
  newPassed: number;
}): { triggered: boolean; reasons: string[] } {
  const minNewTrialsRaw = input.thresholds.minNewTrials;
  const minNewTrials =
    typeof minNewTrialsRaw === 'number' && Number.isFinite(minNewTrialsRaw)
      ? Math.max(1, Math.floor(minNewTrialsRaw))
      : 2;
  if (input.newTrials < minNewTrials) {
    return { triggered: false, reasons: [] };
  }
  const reasons: string[] = [];
  const maxEtaDrop =
    typeof input.thresholds.maxEtaDrop === 'number' &&
    Number.isFinite(input.thresholds.maxEtaDrop)
      ? input.thresholds.maxEtaDrop
      : 0.2;
  const etaDrop = input.baselineEta - input.currentEta;
  if (etaDrop > maxEtaDrop) {
    reasons.push(`eta_drop:${etaDrop.toFixed(4)}>${maxEtaDrop}`);
  }
  const minPassRate = input.thresholds.minPassRate;
  if (typeof minPassRate === 'number' && Number.isFinite(minPassRate)) {
    const passRate = input.newTrials > 0 ? input.newPassed / input.newTrials : 0;
    if (passRate < minPassRate) {
      reasons.push(
        `pass_rate_below_threshold:${passRate.toFixed(2)}<${minPassRate}`,
      );
    }
  }
  return { triggered: reasons.length > 0, reasons };
}

/** 消融裁判：按卡片边际效用（salvagePer1kTok）给出保留/建议退役/红线保护 */
export function buildAblationCard(input: {
  skillCardId: string;
  name: string;
  status: SkillCardStatus;
  snapshot: SkillCardSnapshot;
  trials: TrialRecord[];
}): EvolutionAblationCard {
  const replay = replayEta(input.trials, 0.5);
  const useReplay = replay.attempts > 0;
  const attempts = useReplay
    ? replay.attempts
    : input.snapshot.trialsAttempted;
  const passes = useReplay ? replay.passes : input.snapshot.trialsPassed;
  const eta = useReplay ? replay.eta : input.snapshot.eta;
  const estTokens = cardTextTokens(input.snapshot);
  const exposures = Math.max(attempts, 1);
  const tokens = estTokens * exposures;
  const salvagePer1kTok =
    tokens > 0 ? Number(((passes / tokens) * 1000).toFixed(2)) : 0;
  const protectedRedline = (
    input.snapshot.origin === 'manual' || input.snapshot.pinned === true
  );
  let verdict: EvolutionAblationCard['verdict'];
  let verdictReason: string;
  if (protectedRedline) {
    verdict = 'protected_redline';
    verdictReason = '人工上报/固定的技能卡属于安全红线，不参与自动消融或退役';
  } else if (attempts >= 3 && passes === 0 && eta <= 0.25) {
    verdict = 'retire_candidate';
    verdictReason = `${attempts} 次试验 0 次成功且 η=${eta.toFixed(2)}，可发起退役试验`;
  } else if (attempts >= 3 && passes === 0) {
    verdict = 'retire_candidate';
    verdictReason = `${attempts} 次试验 0 次成功（η=${eta.toFixed(2)}），可发起退役试验（回放复核）`;
  } else {
    verdict = 'keep';
    verdictReason =
      passes > 0
        ? `存在 ${passes} 次成功挽救（salvagePer1kTok=${salvagePer1kTok}），保留`
        : '试验样本不足 3 次，暂不给出退役建议';
  }
  return {
    skillCardId: input.skillCardId,
    name: input.name,
    status: input.status,
    origin: input.snapshot.origin,
    eta: Number(eta.toFixed(4)),
    trialsAttempted: attempts,
    trialsPassed: passes,
    estTokens,
    salvageHits: passes,
    salvagePer1kTok,
    protectedRedline,
    verdict,
    verdictReason,
  };
}

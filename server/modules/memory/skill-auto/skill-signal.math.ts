/**
 * episode 信号数学（纯函数，单测覆盖）：
 * 三维奖励加权 → R_human；反射加权回溯 → 每步 V；时间半衰 → priority。
 * 借鉴 MemOS human-scorer / backprop（设计稿阶段 1），α 首期用确定性替代。
 */
import type { EpisodeReward, TaskEpisodeStep } from '@shared/api.interface';
import { clamp01 } from '../memory-primitives';

export function rHumanOf(reward: EpisodeReward | null | undefined): number | null {
  if (reward === null || reward === undefined) return null;
  const g = reward.goalAchievement;
  const p = reward.processQuality;
  const s = reward.userSatisfaction;
  if (g === undefined && p === undefined && s === undefined) return null;
  return clamp01(0.45 * clamp01(g ?? 0.5) + 0.3 * clamp01(p ?? 0.5) + 0.25 * clamp01(s ?? 0.5));
}

/** episode 级奖励：显式三轴优先，缺省按 outcome 给确定性锚（success 0.8 / failure 0.2 / unknown 0.5） */
export function episodeRewardOf(
  reward: EpisodeReward | null | undefined,
  outcome: string,
): number {
  const explicit = rHumanOf(reward);
  if (explicit !== null) return explicit;
  if (outcome === 'success') return 0.8;
  if (outcome === 'failure') return 0.2;
  return 0.5;
}

/**
 * 反射加权回溯 V_t = α_t·R + (1−α_t)·γ·V_{t+1}（自右向左）。
 * α 首期确定性替代：ok=true 0.8，其余 0.2；γ=0.9。
 */
export function backpropValues(steps: TaskEpisodeStep[], reward: number): number[] {
  const gamma = 0.9;
  const values: number[] = new Array(steps.length).fill(0);
  let next = 0;
  for (let i = steps.length - 1; i >= 0; i--) {
    const alpha = steps[i].ok === true ? 0.8 : 0.2;
    const v = alpha * reward + (1 - alpha) * gamma * next;
    values[i] = v;
    next = v;
  }
  return values;
}

/** priority = max(V,0)·0.5^(Δt_days/halfLifeDays)，半衰期默认 30 天 */
export function priorityOf(value: number, occurredAt: Date, now: Date, halfLifeDays = 30): number {
  const days = Math.max(0, (now.getTime() - occurredAt.getTime()) / 86400000);
  return Math.max(value, 0) * Math.pow(0.5, days / halfLifeDays);
}

/**
 * 簇增益：gain = mean(V | with) − 收缩 mean(V | without)。
 * without 向 0.5 中性基线做 pseudocount=5 收缩（MemOS gain.ts 同式）。
 */
export function gainOf(withValues: number[], withoutValues: number[]): number {
  if (withValues.length === 0) return 0;
  const withMean = withValues.reduce((a: number, b: number) => a + b, 0) / withValues.length;
  const n = withoutValues.length;
  const sum = withoutValues.reduce((a: number, b: number) => a + b, 0);
  const withoutMean = (sum + 0.5 * 5) / (n + 5);
  return withMean - withoutMean;
}

/** 自动卡初始 η：seed = 0.5·clamp(gain) + 0.5·min(1, support/minSupport)，下限抬到检索门槛（本项目 0.5 档） */
export function seedEtaOf(gain: number, support: number, minSupport: number, minEta: number): number {
  const seed = 0.5 * clamp01(gain) + 0.5 * Math.min(1, support / Math.max(1, minSupport));
  return clamp01(Math.max(minEta, seed));
}

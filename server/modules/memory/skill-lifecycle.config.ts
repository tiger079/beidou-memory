/**
 * L1 技能卡生命周期参数（阶段 2 可配置位）：
 * 初始值取文档推荐档（研究报告 §2.5），上线后以 M4 计量 + trial 信号密度再标定。
 * 支持环境变量覆盖，不写死在业务逻辑里。
 */
import { clamp01 } from './memory-primitives';
import { readFloatEnv, readIntEnv } from '@server/common/utils/env';

export { clamp01 };

export interface SkillLifecycleParams {
  /** candidate 晋升/归档考察所需的最少试验次数 */
  candidateTrials: number;
  /** 晋升与门控可见的最小 η */
  minEtaForRetrieval: number;
  /** active 卡 η 低于该值时归档 */
  archiveEta: number;
  /** 控制台点赞/点踩的 η 步长 */
  etaDelta: number;
  /** candidate 卡闲置归档天数 */
  idleArchiveDays: number;
}

const DEFAULTS: SkillLifecycleParams = {
  candidateTrials: 3,
  minEtaForRetrieval: 0.5,
  archiveEta: 0.25,
  etaDelta: 0.1,
  idleArchiveDays: 30,
};

/** 参数解析：默认档 > 环境变量覆盖（SKILL_LIFECYCLE_*） */
export function getSkillLifecycleParams(): SkillLifecycleParams {
  return {
    candidateTrials: readIntEnv(
      'SKILL_LIFECYCLE_CANDIDATE_TRIALS',
      DEFAULTS.candidateTrials,
      true,
    ),
    minEtaForRetrieval: readFloatEnv(
      'SKILL_LIFECYCLE_MIN_ETA',
      DEFAULTS.minEtaForRetrieval,
    ),
    archiveEta: readFloatEnv('SKILL_LIFECYCLE_ARCHIVE_ETA', DEFAULTS.archiveEta),
    etaDelta: readFloatEnv('SKILL_LIFECYCLE_ETA_DELTA', DEFAULTS.etaDelta),
    idleArchiveDays: readIntEnv(
      'SKILL_LIFECYCLE_IDLE_DAYS',
      DEFAULTS.idleArchiveDays,
      true,
    ),
  };
}

/**
 * 试验更新公式（MemOS lifecycle.ts:59-109 先验折叠，priorStrength=1）：
 * 把当前 η 视作 1 个伪观测反解先验，再折入全量试验记录。
 * 参考值：η₀=0.5 的新卡第一次 pass → 0.75；第一次 fail → 0.25。
 */
export function foldEta(
  currentEta: number,
  oldTrials: number,
  oldPassed: number,
  newPassed: number,
  newTrials: number,
): number {
  const priorEta = clamp01(currentEta * (1 + oldTrials) - oldPassed);
  return clamp01((priorEta + newPassed) / (1 + newTrials));
}

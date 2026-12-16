/**
 * 技能卡自动生成参数单点（设计稿附录 B）。
 * 全部环境变量可覆盖；mode=off 时整条自动链路零行为（回滚开关）。
 */
import { readFloatEnv, readIntEnv } from '@server/common/utils/env';

export const SKILL_AUTOGEN_MODES = ['off', 'shadow', 'suggest', 'auto'] as const;
export type SkillAutogenMode = (typeof SKILL_AUTOGEN_MODES)[number];

export interface SkillAutogenParams {
  mode: SkillAutogenMode;
  /** 聚簇最小 distinct episode 数 */
  minCluster: number;
  /** 建卡最小支撑数（distinct episodes） */
  minSupport: number;
  /** 建卡最小增益 */
  minGain: number;
  /** 工具覆盖率下限 */
  toolCoverage: number;
  /** 证据共振下限 */
  resonance: number;
  /** 单次抽取喂入 episode 上限 */
  maxEpisodesPerRun: number;
  /** 单批扫描候选上限 */
  scanWindow: number;
  /** 单库单日抽取 LLM 调用上限 */
  dailyExtract: number;
  /** 单库单日修复 LLM 调用上限 */
  dailyRepair: number;
  /** repair 编辑预算：candidate / active */
  editBudgetCandidate: number;
  editBudgetActive: number;
  /** 同指纹候选被驳回后的冷却天数 */
  rejectCooldownDays: number;
  /** repair 触发：同卡失败试验累计阈值 */
  repairFailThreshold: number;
  /** 触发器在途保护窗（毫秒） */
  inflightTtlMs: number;
}

function readMode(): SkillAutogenMode {
  const raw = process.env.SKILL_AUTOGEN_MODE ?? 'off';
  return (SKILL_AUTOGEN_MODES as readonly string[]).includes(raw)
    ? (raw as SkillAutogenMode)
    : 'off';
}

export function getSkillAutogenParams(): SkillAutogenParams {
  return {
    mode: readMode(),
    minCluster: readIntEnv('SKILL_AUTOGEN_MIN_CLUSTER', 2, true),
    minSupport: readIntEnv('SKILL_AUTOGEN_MIN_SUPPORT', 2, true),
    minGain: readFloatEnv('SKILL_AUTOGEN_MIN_GAIN', 0.02),
    toolCoverage: readFloatEnv('SKILL_AUTOGEN_TOOL_COVERAGE', 0.5),
    resonance: readFloatEnv('SKILL_AUTOGEN_RESONANCE', 0.5),
    maxEpisodesPerRun: readIntEnv('SKILL_AUTOGEN_MAX_EPISODES', 6, true),
    scanWindow: readIntEnv('SKILL_AUTOGEN_SCAN_WINDOW', 500, true),
    dailyExtract: readIntEnv('SKILL_AUTOGEN_DAILY_EXTRACT', 20, true),
    dailyRepair: readIntEnv('SKILL_AUTOGEN_DAILY_REPAIR', 5, true),
    editBudgetCandidate: readIntEnv('SKILL_AUTOGEN_EDIT_BUDGET_CANDIDATE', 3, true),
    editBudgetActive: readIntEnv('SKILL_AUTOGEN_EDIT_BUDGET_ACTIVE', 1, true),
    rejectCooldownDays: readIntEnv('SKILL_AUTOGEN_REJECT_COOLDOWN', 30, true),
    repairFailThreshold: readIntEnv('SKILL_AUTOGEN_REPAIR_FAILS', 2, true),
    inflightTtlMs: readIntEnv('SKILL_AUTOGEN_INFLIGHT_TTL_MS', 10 * 60 * 1000, true),
  };
}

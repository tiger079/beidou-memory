/**
 * v1.48.0 skill_cards.content_history：同名归并覆盖 / 版本还原前把旧内容
 * 追加为前像，倒序（最新在前），保留最近 SKILL_HISTORY_LIMIT 条。
 * 与 mental-model-history.ts 同构；归并与还原两条写路径共用。
 */
import type { SkillCardHistoryEntry } from '@shared/api.interface';
import {
  coerceDecisionGuidance,
  coerceExamples,
  coerceParameters,
  coerceProcedure,
} from './skill-card.util';
import { sanitizeUtf8 } from './text-sanitize';

export const SKILL_HISTORY_LIMIT = 20;

/** 前像采集所需的最小行投影（skill_cards 内容字段） */
export interface SkillCardContentRow {
  version: number;
  invocationGuide: string | null;
  procedureJson: unknown;
  parametersJson: unknown;
  examplesJson: unknown;
  decisionGuidanceJson: unknown;
}

const isEntry = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.version === 'number' &&
    typeof entry.capturedAt === 'string' &&
    (entry.reason === 'merge' ||
      entry.reason === 'restore' ||
      entry.reason === 'repair')
  );
};

/** 读库序列化：content_history → SkillCardHistoryEntry[]（非法条目丢弃） */
export function coerceSkillCardHistory(
  value: unknown,
): SkillCardHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const out: SkillCardHistoryEntry[] = [];
  for (const item of value) {
    if (!isEntry(item)) continue;
    out.push({
      version: item.version as number,
      invocationGuide:
        typeof item.invocationGuide === 'string'
          ? sanitizeUtf8(item.invocationGuide)
          : null,
      procedure: coerceProcedure(item.procedure),
      parameters: coerceParameters(item.parameters),
      examples: coerceExamples(item.examples),
      decisionGuidance: coerceDecisionGuidance(item.decisionGuidance),
      capturedAt: item.capturedAt as string,
      reason: item.reason as SkillCardHistoryEntry['reason'],
    });
  }
  return out;
}

/** 采集当前内容为前像（覆盖 / 还原前调用） */
export function captureSkillCardSnapshot(
  row: SkillCardContentRow,
  reason: SkillCardHistoryEntry['reason'],
): SkillCardHistoryEntry {
  return {
    version: row.version,
    invocationGuide: row.invocationGuide,
    procedure: coerceProcedure(row.procedureJson),
    parameters: coerceParameters(row.parametersJson),
    examples: coerceExamples(row.examplesJson),
    decisionGuidance: coerceDecisionGuidance(row.decisionGuidanceJson),
    capturedAt: new Date().toISOString(),
    reason,
  };
}

export function appendSkillCardHistory(
  existing: unknown,
  captured: SkillCardHistoryEntry,
): SkillCardHistoryEntry[] {
  return [captured, ...coerceSkillCardHistory(existing)].slice(
    0,
    SKILL_HISTORY_LIMIT,
  );
}

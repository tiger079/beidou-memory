/**
 * v1.48.0 技能卡同名归并总结融合（纯函数层）。
 * LLM 输出解析 + 防丢失守卫：并集语义——旧版独有的参数/示例不得在融合中消失，
 * 步骤/指南/决策指引全空视为退化输出。守卫不过或调用失败一律回退整体覆盖（旧行为），
 * 由调用方在归并事件与审计中留痕 mergeMode=overwrite。
 */
import type {
  SkillCardDecisionGuidance,
  SkillCardParameter,
  SkillCardProcedureStep,
} from '@shared/api.interface';
import {
  coerceDecisionGuidance,
  coerceParameters,
  coerceProcedure,
} from './skill-card.util';
import type { SkillCardContentRow } from './skill-card-history';
import { sanitizeUtf8 } from './text-sanitize';

/** 归并时参与融合的新内容（retain 入参归一后的定型值） */
export interface SkillCardMergeIncoming {
  invocationGuide: string | null;
  procedure: SkillCardProcedureStep[];
  parameters: SkillCardParameter[];
  examples: string[];
  decisionGuidance: SkillCardDecisionGuidance | null;
}

export interface SkillCardMergedContent extends SkillCardMergeIncoming {}

/** LLM 对照输入总预算（字符）：超限按 6:4 截断旧/新版，防止超上下文 */
const MERGE_INPUT_MAX_CHARS = 12000;

function clipJson(value: unknown, budget: number): string {
  const text: string = JSON.stringify(value) ?? '';
  return text.length <= budget ? text : `${text.slice(0, budget)}…(截断)`;
}

/** 组装【旧版】【新版】对照文本（插件 input_text） */
export function buildSkillMergeInput(
  old: SkillCardMergeIncoming,
  incoming: SkillCardMergeIncoming,
): string {
  const oldBudget = Math.floor(MERGE_INPUT_MAX_CHARS * 0.6);
  const newBudget = MERGE_INPUT_MAX_CHARS - oldBudget;
  return (
    `【旧版】\n${clipJson(old, oldBudget)}\n\n` +
    `【新版】\n${clipJson(incoming, newBudget)}`
  );
}

/** 旧卡行 → 融合输入形态 */
export function rowToMergeContent(
  row: SkillCardContentRow,
): SkillCardMergeIncoming {
  const examples: string[] = Array.isArray(row.examplesJson)
    ? row.examplesJson
        .filter((v: unknown): v is string => typeof v === 'string')
        .map((v: string) => sanitizeUtf8(v))
    : [];
  return {
    invocationGuide: row.invocationGuide,
    procedure: coerceProcedure(row.procedureJson),
    parameters: coerceParameters(row.parametersJson),
    examples,
    decisionGuidance: coerceDecisionGuidance(row.decisionGuidanceJson),
  };
}

const hasAnyContent = (c: SkillCardMergeIncoming): boolean =>
  (c.invocationGuide !== null && c.invocationGuide.trim().length > 0) ||
  c.procedure.length > 0 ||
  c.parameters.length > 0 ||
  c.examples.length > 0 ||
  c.decisionGuidance !== null;

/**
 * 解析 LLM merged 输出并执行防丢失守卫。
 * 返回 null 表示不可用（结构非法 / 内容退化 / 丢失旧版独有参数或示例），
 * 调用方据此降级整体覆盖。
 */
export function parseMergedSkillCard(
  raw: unknown,
  old: SkillCardMergeIncoming,
): SkillCardMergedContent | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const guide =
    typeof record.invocationGuide === 'string'
      ? sanitizeUtf8(record.invocationGuide).trim()
      : '';
  const merged: SkillCardMergedContent = {
    invocationGuide: guide.length > 0 ? guide : null,
    procedure: coerceProcedure(record.procedure),
    parameters: coerceParameters(record.parameters),
    examples: Array.isArray(record.examples)
      ? record.examples
          .filter((v: unknown): v is string => typeof v === 'string')
          .map((v: string) => sanitizeUtf8(v).trim())
          .filter((v: string) => v.length > 0)
      : [],
    decisionGuidance: coerceDecisionGuidance(record.decisionGuidance),
  };
  if (!hasAnyContent(old)) return merged;
  if (!hasAnyContent(merged)) return null;
  const mergedParamNames = new Set(
    merged.parameters.map((p: SkillCardParameter) => p.name.toLowerCase()),
  );
  const lostParam = old.parameters.some(
    (p: SkillCardParameter) => !mergedParamNames.has(p.name.toLowerCase()),
  );
  if (lostParam) return null;
  const mergedExamples = new Set(merged.examples);
  const lostExample = old.examples.some((e: string) => !mergedExamples.has(e));
  if (lostExample) return null;
  return merged;
}

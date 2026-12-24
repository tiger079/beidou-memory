/**
 * 确定性 verifier（零 LLM，设计稿阶段 5）：
 * 工具覆盖率 / 证据共振 / 结构完整性。引用存活复检在入库事务内做（不在此处）。
 * 借鉴 MemOS verifier.ts:63-100 + agentmemory 结构守卫。
 */
import type { SkillCardDraft, SkillVerifierResult } from '@shared/api.interface';
import { sanitizeUtf8 } from '../text-sanitize';

const NAME_MAX = 255;
const STEP_MIN = 2;
const STEP_MAX = 10;
const STEP_CHAR_MAX = 200;
/** 共振判定：草稿 token 命中任一证据的个数占总 token 的比例（>0 即有交集） */
const RESONANCE_MIN_TOKENS = 2;

/** 分词：拉丁词（≥2 字符）+ CJK 二元组（中文无空格，整句不会命中证据，必须降为二元组） */
export function tokensOf(text: string): Set<string> {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();
  for (const word of lower.match(/[a-z0-9_.-]{2,}/gu) ?? []) {
    tokens.add(word);
  }
  for (const run of lower.match(/[\u4e00-\u9fff]+/gu) ?? []) {
    if (run.length === 1) {
      tokens.add(run);
      continue;
    }
    for (let i = 0; i + 1 < run.length; i++) {
      tokens.add(run.slice(i, i + 2));
    }
  }
  return tokens;
}

function draftTokens(draft: SkillCardDraft): Set<string> {
  const text = [
    draft.name,
    ...draft.trigger,
    ...draft.steps.map((s: { step: string }) => s.step),
    ...draft.parameters.map((p: { name: string }) => p.name),
  ].join(' ');
  return tokensOf(text);
}

export function verifyDraft(
  draft: SkillCardDraft,
  evidenceTexts: string[],
  toolWhitelist: string[],
  thresholds: { toolCoverage: number; resonance: number },
): SkillVerifierResult {
  const name = sanitizeUtf8(draft.name).trim();
  const structural =
    name.length > 0 &&
    name.length <= NAME_MAX &&
    /[\p{L}\p{N}]/u.test(name) &&
    draft.trigger.length >= 1 &&
    draft.trigger.length <= 5 &&
    draft.steps.length >= STEP_MIN &&
    draft.steps.length <= STEP_MAX &&
    draft.steps.every(
      (s: { step: string }) =>
        typeof s.step === 'string' &&
        s.step.trim().length > 0 &&
        s.step.length <= STEP_CHAR_MAX,
    );

  const draftTools = [
    ...new Set(
      draft.steps
        .map((s: { tool?: string }) => (s.tool ?? '').trim())
        .filter((t: string) => t.length > 0),
    ),
  ];
  const whitelist = new Set(toolWhitelist.map((t: string) => t.trim().toLowerCase()));
  const toolCoverage =
    draftTools.length === 0
      ? 1
      : draftTools.filter((t: string) => whitelist.has(t.toLowerCase())).length / draftTools.length;

  const tokens = draftTokens(draft);
  const hitCount = evidenceTexts.filter((text: string) => {
    const lower = text.toLowerCase();
    let hits = 0;
    for (const token of tokens) {
      if (lower.includes(token)) hits++;
      if (hits >= RESONANCE_MIN_TOKENS) return true;
    }
    return false;
  }).length;
  const resonance = evidenceTexts.length === 0 ? 0 : hitCount / evidenceTexts.length;

  const failures: string[] = [];
  if (!structural) failures.push('结构不完整（名称/触发条件/步骤数或长度不合规）');
  if (toolCoverage < thresholds.toolCoverage) failures.push(`工具覆盖率 ${toolCoverage.toFixed(2)} < ${thresholds.toolCoverage}`);
  if (resonance < thresholds.resonance) failures.push(`证据共振 ${resonance.toFixed(2)} < ${thresholds.resonance}`);

  return {
    toolCoverage,
    resonance,
    structural,
    refsAlive: true,
    passed: failures.length === 0,
    failReason: failures.length > 0 ? failures.join('；') : undefined,
  };
}

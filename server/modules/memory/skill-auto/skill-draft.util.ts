/**
 * 草稿归一化与指纹（纯函数）：LLM 输出宽容归一为定型 SkillCardDraft；
 * 指纹 = sha256(bankId + lower(name) + 归一 trigger + 归一 steps)，
 * 借鉴 agentmemory title+trigger+steps 三元组身份（设计稿阶段 2/4）。
 */
import { createHash } from 'crypto';
import type { SkillCardDraft, SkillVerificationItem } from '@shared/api.interface';
import { sanitizeUtf8 } from '../text-sanitize';
import { coerceStringArray } from '../ai.service';

function coerceSteps(value: unknown): SkillCardDraft['steps'] {
  if (!Array.isArray(value)) return [];
  const steps: SkillCardDraft['steps'] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim().length > 0) {
      steps.push({ step: sanitizeUtf8(item).slice(0, 200) });
    } else if (typeof item === 'object' && item !== null) {
      const rec = item as Record<string, unknown>;
      const step = typeof rec.step === 'string' ? sanitizeUtf8(rec.step).trim() : '';
      if (step.length === 0) continue;
      steps.push({
        step: step.slice(0, 200),
        detail: typeof rec.detail === 'string' ? sanitizeUtf8(rec.detail) : undefined,
        tool: typeof rec.tool === 'string' ? sanitizeUtf8(rec.tool).trim() : undefined,
        onFail: typeof rec.onFail === 'string' ? sanitizeUtf8(rec.onFail) : undefined,
      });
    }
    if (steps.length >= 10) break;
  }
  return steps;
}

function coerceParams(value: unknown): SkillCardDraft['parameters'] {
  if (!Array.isArray(value)) return [];
  const params: SkillCardDraft['parameters'] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim().length > 0) {
      params.push({ name: sanitizeUtf8(item).trim() });
    } else if (typeof item === 'object' && item !== null) {
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? sanitizeUtf8(rec.name).trim() : '';
      if (name.length === 0) continue;
      params.push({
        name,
        description:
          typeof rec.description === 'string' ? sanitizeUtf8(rec.description) : undefined,
      });
    }
  }
  return params;
}

function coerceVerification(value: unknown): SkillVerificationItem[] {
  if (!Array.isArray(value)) return [];
  const items: SkillVerificationItem[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const type = typeof rec.type === 'string' ? rec.type.trim() : '';
    if (!['manual', 'command', 'assertion'].includes(type)) continue;
    items.push({
      type,
      content: typeof rec.content === 'string' ? sanitizeUtf8(rec.content) : undefined,
    });
  }
  return items;
}

/** LLM card 对象 → 定型草稿；name 缺失返回 null（调用方按弃权处理） */
export function normalizeDraft(card: unknown): SkillCardDraft | null {
  if (typeof card !== 'object' || card === null) return null;
  const rec = card as Record<string, unknown>;
  const name = typeof rec.name === 'string' ? sanitizeUtf8(rec.name).trim() : '';
  if (name.length === 0) return null;
  return {
    name: name.slice(0, 255),
    trigger: coerceStringArray(rec.trigger).slice(0, 5),
    steps: coerceSteps(rec.steps),
    parameters: coerceParams(rec.parameters),
    examples: coerceStringArray(rec.examples),
    preconditions: coerceStringArray(rec.preconditions),
    preference: coerceStringArray(rec.preference),
    antiPattern: coerceStringArray(rec.antiPattern),
    verification: coerceVerification(rec.verification),
    invalidators: coerceStringArray(rec.invalidators),
  };
}

function normText(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function draftFingerprint(bankId: string, draft: SkillCardDraft): string {
  const payload = [
    bankId,
    normText(draft.name),
    draft.trigger.map(normText).sort().join('|'),
    draft.steps.map((s: { step: string }) => normText(s.step)).join('|'),
  ].join('\n');
  return createHash('sha256').update(payload).digest('hex').slice(0, 64);
}

/** episode 幂等指纹（taskId 缺失时的兜底去重键） */
export function episodeFingerprint(bankId: string, goal: string, steps: { action: string }[]): string {
  const payload = [bankId, normText(goal), steps.map((s: { action: string }) => normText(s.action)).join('|')].join('\n');
  return createHash('sha256').update(payload).digest('hex').slice(0, 64);
}

/** 判等签名：小写 + 剥空白与常见中英标点，只比内容不比格式 */
function signatureText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\-_()（）[\]【】.,，。:：;；/\\@×*#+·「」『』<>《》~!！?？"']/g, '');
}

/** 旧卡内容快照（判等只看步骤骨架） */
export interface ExistingCardContent {
  procedure: SkillCardDraft['steps'];
}

/**
 * 草稿是否被旧卡完全覆盖（无实质新增）。
 *
 * ignore（等价强化）的确定性兑底：分类器提示词要求「完全等价、无任何新增信息」才判
 * ignore，实测步骤**逐字相同**的草稿仍被判 merge（理由「补充了操作步骤和前置条件」）——
 * 于是 rediscovery 机制形同虚设。
 *
 * 只看步骤骨架：技能身份由 steps 决定（与 draftFingerprint 同口径）；参数/示例/反模式
 * 的措辞每次抽取都变（实测同输入抽出「时间窗」vs「时间范围」），作为硬条件会让判等永不
 * 命中。步骤有新增仍走 LLM 四值判定，新增信息由 merge 路径保留。
 */
export function isRedundantDraft(
  draft: SkillCardDraft,
  existing: ExistingCardContent,
): boolean {
  if (draft.steps.length === 0) return false;
  if (draft.steps.length > existing.procedure.length) return false;
  const stepSet = new Set(
    existing.procedure.map((step) => signatureText(step.step)),
  );
  for (const step of draft.steps) {
    if (!stepSet.has(signatureText(step.step))) return false;
  }
  return true;
}

/**
 * 步骤骨架零重合（做法互斥的确定性信号，v1.50.0）。
 * 六仓调研结论：没有任何一仓把 supersede 交给 LLM 自由判定（MemOS 用确定性
 * rebuild，GBrain 用退役公式）；本项目分类器实测对同 goal 不同做法一律判
 * create/merge。零重合 + 旧卡低 η 时把 LLM 的 create/merge 升格为 supersede
 * 候选（仍需人工接受才退役）；部分重合说明做法有共享部分，不升格。
 * 任一侧步骤为空时返回 false（无证据不判互斥）。
 */
export function stepsDisjoint(
  draft: SkillCardDraft,
  existing: ExistingCardContent,
): boolean {
  if (draft.steps.length === 0 || existing.procedure.length === 0) return false;
  const stepSet = new Set(
    existing.procedure.map((step) => signatureText(step.step)),
  );
  return draft.steps.every(
    (step) => !stepSet.has(signatureText(step.step)),
  );
}

/** 草稿与旧卡的步骤骨架重合数（signatureText 同口径，v1.50.0） */
export function sharedStepCount(
  draft: SkillCardDraft,
  existing: ExistingCardContent,
): number {
  if (draft.steps.length === 0 || existing.procedure.length === 0) return 0;
  const stepSet = new Set(
    existing.procedure.map((step) => signatureText(step.step)),
  );
  let shared = 0;
  for (const step of draft.steps) {
    if (stepSet.has(signatureText(step.step))) shared += 1;
  }
  return shared;
}

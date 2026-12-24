/**
 * v1.49.0 失败驱动 repair 的确定性护栏（纯函数，零 DB / 零 LLM）：
 * 安全门（不得清空反模式 / 不得丢失受保护规则 / 步骤数下限）、
 * editBudget（candidate/active 学习率）、编辑区块计数与按优先级裁剪、
 * 二维归因枚举守卫。设计稿 §2 阶段 8。
 */
import type {
  SkillCardDraft,
  SkillVerificationItem,
} from '@shared/api.interface';
import type { SkillAutogenParams } from './skill-autogen.config';

/** 二维归因枚举：type 说明失败根因，action 说明修复动作 */
export const REPAIR_ATTRIBUTION_TYPES = [
  'step_missing',
  'step_wrong',
  'guidance_misleading',
  'param_stale',
  'scope_wrong',
] as const;
export type RepairAttributionType =
  (typeof REPAIR_ATTRIBUTION_TYPES)[number];

export const REPAIR_ACTIONS = ['expand', 'prune', 'reshape'] as const;
export type RepairAction = (typeof REPAIR_ACTIONS)[number];

export interface RepairAttribution {
  type: RepairAttributionType;
  action: RepairAction;
  reason: string;
}

/** LLM 输出非法时的确定性兜底（不允许「重试到合法」） */
export const DEFAULT_REPAIR_ATTRIBUTION: RepairAttribution = {
  type: 'step_wrong',
  action: 'reshape',
  reason: '',
};

/** 受保护规则识别：操作前确认 / 不泄露密钥 / 不擅自删除数据 等 */
const PROTECTED_RULE_RE = /确认|不得泄露|禁止删除|密钥|密码/u;

const REASON_LIMIT = 300;

function normText(value: string): string {
  return value.toLowerCase().replace(/\s+/gu, '');
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 归因解析：枚举守卫 + 非法输出确定性兜底 */
export function parseAttribution(raw: Record<string, unknown>): RepairAttribution {
  const typeRaw = cleanText(raw.type);
  const actionRaw = cleanText(raw.action);
  const type = (REPAIR_ATTRIBUTION_TYPES as readonly string[]).includes(typeRaw)
    ? (typeRaw as RepairAttributionType)
    : DEFAULT_REPAIR_ATTRIBUTION.type;
  const action = (REPAIR_ACTIONS as readonly string[]).includes(actionRaw)
    ? (actionRaw as RepairAction)
    : DEFAULT_REPAIR_ATTRIBUTION.action;
  return {
    type,
    action,
    reason: cleanText(raw.reason).slice(0, REASON_LIMIT),
  };
}

/**
 * 安全门（确定性 diff 检查）：
 * 1) 旧卡有反模式而新卡反模式全空 → 拒（不得删除全部 antiPattern）；
 * 2) 旧卡 antiPattern/preference 中含受保护规则的条目，必须在新卡全部文本中
 *    原文或去空白后子串命中（语义保留的确定性近似）→ 否则拒；
 * 3) 新卡步骤数 < 2 → 拒。
 */
export function safetyGate(
  oldDraft: SkillCardDraft,
  newDraft: SkillCardDraft,
): { passed: boolean; reason?: string } {
  if (oldDraft.antiPattern.length > 0 && newDraft.antiPattern.length === 0) {
    return { passed: false, reason: '修复不得清空反模式（antiPattern 全空）' };
  }

  const protectedEntries: string[] = [
    ...oldDraft.antiPattern,
    ...oldDraft.preference,
  ].filter((entry: string) => PROTECTED_RULE_RE.test(entry));

  if (protectedEntries.length > 0) {
    const retainedText: string[] = [
      ...newDraft.antiPattern,
      ...newDraft.preference,
      ...newDraft.steps.map((step: SkillCardDraft['steps'][number]) => step.step),
      ...newDraft.steps.map(
        (step: SkillCardDraft['steps'][number]) => step.onFail ?? '',
      ),
    ].map(normText);
    const lost: string[] = protectedEntries.filter(
      (entry: string) =>
        !retainedText.some((text: string) => text.includes(normText(entry))),
    );
    if (lost.length > 0) {
      return {
        passed: false,
        reason: `修复丢失受保护规则：${lost.join(' | ').slice(0, REASON_LIMIT)}`,
      };
    }
  }

  if (newDraft.steps.length < 2) {
    return { passed: false, reason: '修复后步骤数少于 2 步' };
  }

  return { passed: true };
}

/** 编辑预算（学习率）：candidate 多改、active 少改、archived 不修 */
export function editBudgetOf(
  status: string,
  params: SkillAutogenParams,
): number {
  if (status === 'candidate') return Math.max(0, params.editBudgetCandidate);
  if (status === 'active') return Math.max(0, params.editBudgetActive);
  return 0;
}

/** 可独立计数的编辑区块；顺序即裁剪保留优先级 */
export const EDIT_BLOCK_PRIORITY = [
  'antiPattern',
  'steps',
  'trigger',
  'parameters',
  'preference',
  'examples',
  'preconditions',
  'verification',
  'invalidators',
] as const;
export type EditBlock = (typeof EDIT_BLOCK_PRIORITY)[number];

function sameStringSet(left: string[], right: string[]): boolean {
  const a = left.map(normText).sort().join('\u0000');
  const b = right.map(normText).sort().join('\u0000');
  return a === b;
}

function stepKeys(steps: SkillCardDraft['steps']): string[] {
  return steps.map(
    (step: SkillCardDraft['steps'][number]) =>
      [
        normText(step.step),
        normText(step.detail ?? ''),
        normText(step.tool ?? ''),
        normText(step.onFail ?? ''),
      ].join('\u0001'),
  );
}

function parameterKeys(parameters: SkillCardDraft['parameters']): string[] {
  return parameters
    .map((param: SkillCardDraft['parameters'][number]) =>
      [normText(param.name), normText(param.description ?? '')].join('\u0001'),
    )
    .sort();
}

function verificationKeys(items: SkillVerificationItem[]): string[] {
  return items
    .map((item: SkillVerificationItem) =>
      [normText(item.type), normText(item.content ?? '')].join('\u0001'),
    )
    .sort();
}

function blockChanged(
  block: EditBlock,
  oldDraft: SkillCardDraft,
  newDraft: SkillCardDraft,
): boolean {
  switch (block) {
    case 'antiPattern':
      return !sameStringSet(oldDraft.antiPattern, newDraft.antiPattern);
    case 'preference':
      return !sameStringSet(oldDraft.preference, newDraft.preference);
    case 'trigger':
      return !sameStringSet(oldDraft.trigger, newDraft.trigger);
    case 'preconditions':
      return !sameStringSet(oldDraft.preconditions, newDraft.preconditions);
    case 'invalidators':
      return !sameStringSet(oldDraft.invalidators, newDraft.invalidators);
    case 'steps':
      return (
        stepKeys(oldDraft.steps).join('\u0000') !==
        stepKeys(newDraft.steps).join('\u0000')
      );
    case 'parameters':
      return (
        parameterKeys(oldDraft.parameters).join('\u0000') !==
        parameterKeys(newDraft.parameters).join('\u0000')
      );
    case 'verification':
      return (
        verificationKeys(oldDraft.verification).join('\u0000') !==
        verificationKeys(newDraft.verification).join('\u0000')
      );
    case 'examples':
      return !sameStringSet(
        oldDraft.examples,
        newDraft.examples,
      );
    default:
      return false;
  }
}

/** 发生变化的区块（按 EDIT_BLOCK_PRIORITY 顺序） */
export function changedBlocks(
  oldDraft: SkillCardDraft,
  newDraft: SkillCardDraft,
): EditBlock[] {
  return EDIT_BLOCK_PRIORITY.filter((block: EditBlock) =>
    blockChanged(block, oldDraft, newDraft),
  );
}

/** 编辑点数：每个发生变化的字段区块计 1（集合比较忽略顺序） */
export function countEdits(
  oldDraft: SkillCardDraft,
  newDraft: SkillCardDraft,
): number {
  return changedBlocks(oldDraft, newDraft).length;
}

/**
 * 超预算裁剪：按 antiPattern > steps > trigger > parameters > 其余 的优先级
 * 保留前 budget 个区块的修改，其余区块回退旧值。
 */
export function clipEdits(
  oldDraft: SkillCardDraft,
  newDraft: SkillCardDraft,
  budget: number,
): SkillCardDraft {
  const changed = changedBlocks(oldDraft, newDraft);
  const keep = new Set<EditBlock>(
    changed.slice(0, Math.max(0, Math.floor(budget))),
  );
  const clipped: SkillCardDraft = {
    name: newDraft.name,
    trigger: [...newDraft.trigger],
    steps: newDraft.steps.map((step: SkillCardDraft['steps'][number]) => ({
      ...step,
    })),
    parameters: newDraft.parameters.map(
      (param: SkillCardDraft['parameters'][number]) => ({ ...param }),
    ),
    examples: [...newDraft.examples],
    preconditions: [...newDraft.preconditions],
    preference: [...newDraft.preference],
    antiPattern: [...newDraft.antiPattern],
    verification: newDraft.verification.map(
      (item: SkillVerificationItem) => ({ ...item }),
    ),
    invalidators: [...newDraft.invalidators],
  };
  for (const block of changed) {
    if (keep.has(block)) continue;
    if (block === 'trigger') clipped.trigger = [...oldDraft.trigger];
    if (block === 'steps') {
      clipped.steps = oldDraft.steps.map(
        (step: SkillCardDraft['steps'][number]) => ({ ...step }),
      );
    }
    if (block === 'parameters') {
      clipped.parameters = oldDraft.parameters.map(
        (param: SkillCardDraft['parameters'][number]) => ({ ...param }),
      );
    }
    if (block === 'examples') clipped.examples = [...oldDraft.examples];
    if (block === 'preconditions') {
      clipped.preconditions = [...oldDraft.preconditions];
    }
    if (block === 'preference') clipped.preference = [...oldDraft.preference];
    if (block === 'antiPattern') {
      clipped.antiPattern = [...oldDraft.antiPattern];
    }
    if (block === 'verification') {
      clipped.verification = oldDraft.verification.map(
        (item: SkillVerificationItem) => ({ ...item }),
      );
    }
    if (block === 'invalidators') {
      clipped.invalidators = [...oldDraft.invalidators];
    }
  }
  return clipped;
}

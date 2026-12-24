import type {
  SkillCardDecisionGuidance,
  SkillCardParameter,
  SkillCardProcedureStep,
} from '@shared/api.interface';
import { sanitizeUtf8 } from './text-sanitize';

function toCleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = sanitizeUtf8(value).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function stringifyUnknown(value: unknown): string {
  try {
    return sanitizeUtf8(JSON.stringify(value) ?? '');
  } catch {
    return '';
  }
}

/** retain 入参归一：procedure（字符串数组 / 对象数组 / 对象映射均可） */
export function normalizeProcedure(input: unknown): SkillCardProcedureStep[] {
  if (input === undefined || input === null) return [];
  const out: SkillCardProcedureStep[] = [];
  const pushValue = (value: unknown): void => {
    if (typeof value === 'string') {
      const step = toCleanString(value);
      if (step !== null) out.push({ step });
      return;
    }
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const o = value as Record<string, unknown>;
      if (typeof o.step === 'string') {
        const step = toCleanString(o.step);
        const detail = toCleanString(o.detail ?? o.description);
        if (step !== null) {
          out.push(detail !== null ? { step, detail } : { step });
        }
        return;
      }
      const flattened = stringifyUnknown(value);
      if (flattened.length > 2) out.push({ step: flattened });
    }
  };
  if (Array.isArray(input)) {
    for (const value of input) pushValue(value);
    return out;
  }
  if (typeof input === 'object') {
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      const step = toCleanString(key);
      if (step === null) continue;
      if (typeof value === 'string') {
        const detail = toCleanString(value);
        out.push(detail !== null ? { step, detail } : { step });
      } else {
        out.push({ step });
      }
    }
  }
  return out;
}

/** retain 入参归一：parameters（对象数组 / 字符串数组 / 对象映射均可） */
export function normalizeParameters(input: unknown): SkillCardParameter[] {
  if (input === undefined || input === null) return [];
  const out: SkillCardParameter[] = [];
  const pushValue = (value: unknown): void => {
    if (typeof value === 'string') {
      const name = toCleanString(value);
      if (name !== null) out.push({ name });
      return;
    }
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const o = value as Record<string, unknown>;
      if (typeof o.name === 'string') {
        const name = toCleanString(o.name);
        const description = toCleanString(o.description ?? o.desc);
        if (name !== null) {
          out.push(description !== null ? { name, description } : { name });
        }
        return;
      }
      const flattened = stringifyUnknown(value);
      if (flattened.length > 2) out.push({ name: flattened });
    }
  };
  if (Array.isArray(input)) {
    for (const value of input) pushValue(value);
    return out;
  }
  if (typeof input === 'object') {
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      const name = toCleanString(key);
      if (name === null) continue;
      if (typeof value === 'string') {
        const description = toCleanString(value);
        out.push(description !== null ? { name, description } : { name });
      } else {
        out.push({ name });
      }
    }
  }
  return out;
}

/** retain 入参归一：examples（字符串直接存，对象序列化为 JSON 字符串） */
export function normalizeExamples(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const value of input) {
    if (typeof value === 'string') {
      const cleaned = toCleanString(value);
      if (cleaned !== null) out.push(cleaned);
    } else if (value !== null && typeof value === 'object') {
      const flattened = stringifyUnknown(value);
      if (flattened.length > 2) out.push(flattened);
    }
  }
  return out;
}

/** retain 入参归一：decisionGuidance（两侧数组清洗，全空则返回 null 不落库） */
export function normalizeDecisionGuidance(
  input: { preference?: string[]; antiPattern?: string[] } | undefined,
): SkillCardDecisionGuidance | null {
  if (input === undefined || input === null) return null;
  const preference = Array.isArray(input.preference)
    ? input.preference
        .map((v: string) => toCleanString(v))
        .filter((v: string | null): v is string => v !== null)
    : [];
  const antiPattern = Array.isArray(input.antiPattern)
    ? input.antiPattern
        .map((v: string) => toCleanString(v))
        .filter((v: string | null): v is string => v !== null)
    : [];
  if (preference.length === 0 && antiPattern.length === 0) return null;
  return { preference, antiPattern };
}

/** 控制台读库序列化：procedure_json → SkillCardProcedureStep[] */
export function coerceProcedure(value: unknown): SkillCardProcedureStep[] {
  if (!Array.isArray(value)) return [];
  const out: SkillCardProcedureStep[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    if (typeof o.step !== 'string') continue;
    const step = sanitizeUtf8(o.step);
    const detail =
      typeof o.detail === 'string' ? sanitizeUtf8(o.detail) : undefined;
    out.push(detail !== undefined ? { step, detail } : { step });
  }
  return out;
}

/** 控制台读库序列化：parameters_json → SkillCardParameter[] */
export function coerceParameters(value: unknown): SkillCardParameter[] {
  if (!Array.isArray(value)) return [];
  const out: SkillCardParameter[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    if (typeof o.name !== 'string') continue;
    const name = sanitizeUtf8(o.name);
    const description =
      typeof o.description === 'string' ? sanitizeUtf8(o.description) : undefined;
    out.push(description !== undefined ? { name, description } : { name });
  }
  return out;
}

/** 控制台读库序列化：examples_json → unknown[] */
export function coerceExamples(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 控制台读库序列化：decision_guidance_json → SkillCardDecisionGuidance | null */
export function coerceDecisionGuidance(
  value: unknown,
): SkillCardDecisionGuidance | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const o = value as Record<string, unknown>;
  const preference = Array.isArray(o.preference)
    ? o.preference.filter((v: unknown): v is string => typeof v === 'string')
    : [];
  const antiPattern = Array.isArray(o.antiPattern)
    ? o.antiPattern.filter((v: unknown): v is string => typeof v === 'string')
    : [];
  if (preference.length === 0 && antiPattern.length === 0) return null;
  return { preference, antiPattern };
}

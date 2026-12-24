/**
 * v1.23.0 mental_models.history：覆盖 answer 前把旧答案追加为历史前像，
 * 倒序（最新在前），保留最近 HISTORY_LIMIT 条。三处刷新入口共用。
 */
import type { MentalModelHistoryEntry } from '@shared/api.interface';

export const HISTORY_LIMIT = 20;

const isEntry = (value: unknown): value is MentalModelHistoryEntry => {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.answer === 'string' &&
    typeof entry.capturedAt === 'string' &&
    (entry.refreshedAt === null || typeof entry.refreshedAt === 'string')
  );
};

export function appendModelHistory(
  existing: unknown,
  captured: MentalModelHistoryEntry,
): MentalModelHistoryEntry[] {
  const prior: MentalModelHistoryEntry[] = Array.isArray(existing)
    ? existing.filter(isEntry)
    : [];
  return [captured, ...prior].slice(0, HISTORY_LIMIT);
}

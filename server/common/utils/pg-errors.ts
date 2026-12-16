/** 沿 cause 链取 PostgreSQL SQLSTATE：Drizzle 把 driver 错误包在外层 error 的 cause 上 */
export function pgSqlStateOf(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== null && current !== undefined && !seen.has(current)) {
    seen.add(current);
    if (typeof current !== 'object') return undefined;
    const code: unknown = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/u.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** 唯一约束冲突（23505） */
export function isPgUniqueViolation(error: unknown): boolean {
  return pgSqlStateOf(error) === '23505';
}

/**
 * 沿 cause 链取 PostgreSQL 诊断字段（constraint / detail / column / table），
 * 拼成 "constraint=..., detail=..." 供失败留痕；无诊断字段返回空串。
 * 仅有 SQLSTATE 不足以定位是哪条约束冲突，约束名才是可操作信息。
 */
export function pgConstraintOf(error: unknown): string {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== null && current !== undefined && !seen.has(current)) {
    seen.add(current);
    if (typeof current !== 'object') break;
    const source = current as {
      constraint?: unknown;
      detail?: unknown;
      column?: unknown;
      table?: unknown;
      cause?: unknown;
    };
    const parts: string[] = [];
    if (typeof source.constraint === 'string') {
      parts.push(`constraint=${source.constraint}`);
    }
    if (typeof source.table === 'string') {
      parts.push(`table=${source.table}`);
    }
    if (typeof source.column === 'string') {
      parts.push(`column=${source.column}`);
    }
    if (typeof source.detail === 'string') {
      parts.push(`detail=${source.detail}`);
    }
    if (parts.length > 0) return parts.join(', ');
    current = source.cause;
  }
  return '';
}

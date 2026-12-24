/**
 * 通用序列化原语：Date → ISO 字符串、未知值 → 字符串数组。
 * 控制台展示层与记忆核心域共用，避免任一域反向依赖另一域。
 */

export const toStrArr = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

export const toIso = (value: Date): string => value.toISOString();

export const toIsoOrNull = (value: unknown): string | null => {
  let date: Date | null = null;
  if (value instanceof Date) date = value;
  else if (typeof value === 'string') date = new Date(value);
  if (date === null || Number.isNaN(date.getTime())) return null;
  return date.toISOString();
};

/** 服务端环境变量读取单点：缺必填报错、数值带默认值与区间校验 */

/** 必填字符串：缺失或空串抛错（报错文案沿用 openai-compat 模式） */
export function requireEnv(name: string): string {
  const value: string | undefined = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(
      `openai-compat 模式缺少环境变量 ${name}（AI_PROVIDER=openai-compat 时必填）`,
    );
  }
  return value.trim();
}

/**
 * 正整数读取：未设置/空串/非数值/非正数回退默认值。
 * strict=true 时非整数同样回退（不取整），否则向下取整。
 */
export function readIntEnv(
  name: string,
  fallback: number,
  strict = false,
): number {
  const raw: string | undefined = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed: number = Number(raw);
  if (strict) {
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * 布尔读取：true/1/on/yes/y 为真，false/0/off/no/n 为假（大小写不敏感），
 * 未设置或非法值回退默认值。
 * 别名不是冗余：compose / env.example / README 写的是 `on/off`（与 shell、
 * pgvector 文档习惯一致），只认 true/1 会让 `EMBED_ANN_SHADOW=on` 静默退回默认值。
 */
export function readBoolEnv(name: string, fallback: boolean): boolean {
  const raw: string | undefined = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value: string = raw.trim().toLowerCase();
  if (['true', '1', 'on', 'yes', 'y'].includes(value)) return true;
  if (['false', '0', 'off', 'no', 'n'].includes(value)) return false;
  return fallback;
}

/** 布尔变量的原始字符串（排障用：回显实际配置值而不是解释后的布尔） */
export function readRawEnv(name: string): string {
  return (process.env[name] ?? '').trim();
}

/** 非负浮点读取：超出 [0, max] 回退默认值 */
export function readFloatEnv(name: string, fallback: number, max = 1): number {
  const raw: string | undefined = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed: number = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= max
    ? parsed
    : fallback;
}

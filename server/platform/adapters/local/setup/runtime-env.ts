import { createHash } from 'crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';

const logger = new Logger('SetupRuntimeEnv');

export const RUNTIME_ENV_FILENAME = 'runtime.env';

const RUNTIME_ENV_HEADER: string[] = [
  '# 由安装向导生成（v1.60.0+）。手工编辑同样生效，但需重启 app 容器。',
  '# 本文件优先级高于 .env：同名键以本文件为准（应用启动时白名单加载）。',
  '# 维度（LLM_EMBED_DIMS）与影子列开关属建库期配置，只能在 .env 里改。',
];

/**
 * 允许由 `runtime.env` 提供的键。
 *
 * 白名单而不是黑名单：这个文件是容器内可写卷，能写它的人已经能改挂载，
 * 但「写进 runtime.env 就覆盖进程环境」仍是攻击面——限定范围后，
 * 即使误写 `DATABASE_URL` 也不会把连接指向别处，只会被忽略并告警。
 */
export const RUNTIME_ENV_KEYS = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_EMBED_BASE_URL',
  'LLM_EMBED_API_KEY',
  'LLM_CHAT_MODEL',
  'LLM_EMBED_MODEL',
  'LLM_CALL_TIMEOUT_LONG_MS',
  'LLM_CALL_TIMEOUT_SHORT_MS',
  'EMBED_ANN_CANDIDATES',
  'EMBED_ANN_EF_SEARCH',
  'EMBED_ANN_MAX_SCAN_TUPLES',
  'ANN_SHADOW_STRICT',
  'EMBED_SWEEP_MINUTES',
  'SESSION_SECRET',
  'SESSION_EPOCH',
  'CONSOLE_USERS',
  'NOTIFY_WEBHOOK_URL',
  'OPENAPI_API_KEYS',
  'LOCAL_SCHEDULER_ENABLED',
  'LOCAL_DRAIN_INTERVAL_MS',
  'LOCAL_DRAIN_BATCH',
  'COOKIE_SECURE',
  'BODY_SIZE_LIMIT',
  'CONFIG_REV',
] as const;

export type RuntimeEnvKey = (typeof RUNTIME_ENV_KEYS)[number];

/**
 * 明确拒绝的键（即便看起来像应用配置）。
 *
 * - `LLM_EMBED_DIMS` / `EMBED_ANN_SHADOW`：db 容器 initdb 按 `.env` 渲染建库 SQL，
 *   只改应用侧会造成「列 1024 / 应用 4096」，启动自检直接退出。
 * - `DATABASE_URL` / `DB_*` / `SERVER_*` / `PLATFORM_RUNTIME` / `AI_PROVIDER` / `TZ`：
 *   由 compose 派生或决定装配形态，运行期改写只会制造两种形态的语义分裂。
 */
export const RUNTIME_ENV_DENIED_KEYS = [
  'LLM_EMBED_DIMS',
  'EMBED_ANN_SHADOW',
  'DATABASE_URL',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
  'SERVER_PORT',
  'SERVER_HOST',
  'PLATFORM_RUNTIME',
  'AI_PROVIDER',
  'TZ',
  'APP_TITLE',
  'APP_PORT',
  'PG_RANDOM_PAGE_COST',
  'PG_EFFECTIVE_CACHE_SIZE',
] as const;

/** 向导写入的键（不含自动生成的 CONFIG_REV），用于计算 configRev 与判断「是否开始过」 */
export const RUNTIME_ENV_WIZARD_KEYS: RuntimeEnvKey[] = RUNTIME_ENV_KEYS.filter(
  (key: RuntimeEnvKey): boolean => key !== 'CONFIG_REV',
);

/**
 * `SESSION_SECRET` 不计入「已开始配置」信号：
 * 首启自动生成它就会写文件，如果算数，全新部署会被误判成 `configuring`。
 */
const NOT_A_SETUP_SIGNAL: RuntimeEnvKey[] = ['SESSION_SECRET'];

export const isRuntimeEnvKey = (key: string): key is RuntimeEnvKey =>
  (RUNTIME_ENV_KEYS as readonly string[]).includes(key);

export const isRuntimeEnvDeniedKey = (key: string): boolean =>
  (RUNTIME_ENV_DENIED_KEYS as readonly string[]).includes(key);

/** 容器内目录；测试通过 SETUP_CONFIG_DIR 指向 tmp 目录 */
export function runtimeEnvDir(): string {
  const override: string = (process.env.SETUP_CONFIG_DIR ?? '').trim();
  return override.length > 0 ? override : '/app/config';
}

export function runtimeEnvPath(): string {
  return join(runtimeEnvDir(), RUNTIME_ENV_FILENAME);
}

export function runtimeEnvExists(): boolean {
  return existsSync(runtimeEnvPath());
}

interface ParsedRuntimeEnv {
  values: Map<string, string>;
  ignored: string[];
}

/**
 * 严格解析 `KEY=value`。
 *
 * 不复用 shell `source`：`.env` 里的 bcrypt 哈希形如 `$2b$12$...`，
 * shell 会把 `$2` / `$1` 当变量展开直接毁掉哈希。这里只做字面解析，
 * 顺带剥一层成对引号（兼容运维手工编辑）。
 */
export function parseRuntimeEnv(text: string): ParsedRuntimeEnv {
  const values = new Map<string, string>();
  const ignored: string[] = [];
  for (const rawLine of text.split(/\r?\n/u)) {
    const line: string = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) continue;
    const eq: number = line.indexOf('=');
    if (eq <= 0) {
      ignored.push(line.slice(0, 40));
      continue;
    }
    const key: string = line.slice(0, eq).trim();
    if (!isRuntimeEnvKey(key)) {
      ignored.push(key);
      continue;
    }
    let value: string = line.slice(eq + 1).trim();
    const quoted: boolean =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")));
    if (quoted) value = value.slice(1, -1);
    values.set(key, value);
  }
  return { values, ignored };
}

function readRuntimeEnvText(): string | null {
  const path: string = runtimeEnvPath();
  if (!existsSync(path)) return null;
  return readFileSync(path, 'utf8');
}

/** 只读文件内容（不碰 process.env） */
export function readRuntimeEnvValues(): Map<string, string> {
  const text: string | null = readRuntimeEnvText();
  if (text === null) return new Map<string, string>();
  const parsed: ParsedRuntimeEnv = parseRuntimeEnv(text);
  return parsed.values;
}

export interface RuntimeEnvLoadResult {
  exists: boolean;
  loaded: string[];
  ignored: string[];
}

/**
 * 启动期加载：把 runtime.env 的白名单键写入 `process.env`（覆盖同名键）。
 *
 * 覆盖方向是刻意的：compose `environment:` < `.env`（env_file）< `runtime.env`。
 * 必须在本进程任何配置读取之前调用（`main.local.ts` 的 bootstrap 第一行）。
 */
export function loadRuntimeEnv(): RuntimeEnvLoadResult {
  const text: string | null = readRuntimeEnvText();
  if (text === null) return { exists: false, loaded: [], ignored: [] };
  const parsed: ParsedRuntimeEnv = parseRuntimeEnv(text);
  const loaded: string[] = [];
  for (const [key, value] of parsed.values) {
    process.env[key] = value;
    loaded.push(key);
  }
  if (parsed.ignored.length > 0) {
    logger.warn(
      `runtime.env 含未受支持的键，已忽略：${parsed.ignored.join(', ')}` +
        '（维度与连接类配置请改 .env）',
    );
  }
  return { exists: true, loaded, ignored: parsed.ignored };
}

function sanitizeValue(value: string): string {
  return value.replace(/[\r\n]+/gu, ' ').trim();
}

function renderRuntimeEnv(values: Map<string, string>): string {
  const keys: string[] = [...values.keys()]
    .filter((key: string): boolean => isRuntimeEnvKey(key))
    .sort();
  const lines: string[] = [...RUNTIME_ENV_HEADER];
  for (const key of keys) {
    lines.push(`${key}=${sanitizeValue(values.get(key) ?? '')}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * 原子写：`.tmp` + `rename`，权限 0600。
 *
 * 直接覆写会让「写一半 + 进程重启」读到残缺配置；rename 在同一文件系统内是原子的。
 */
export function writeRuntimeEnvValues(values: Map<string, string>): void {
  const dir: string = runtimeEnvDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target: string = runtimeEnvPath();
  const tmp: string = `${target}.tmp`;
  writeFileSync(tmp, renderRuntimeEnv(values), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, target);
  chmodSync(target, 0o600);
}

/** 合并写入：只读文件里的既有值，不把 compose 注入的值固化进文件 */
export function mergeRuntimeEnv(patch: Record<string, string>): Map<string, string> {
  const merged: Map<string, string> = readRuntimeEnvValues();
  for (const [key, value] of Object.entries(patch)) {
    if (!isRuntimeEnvKey(key)) {
      throw new Error(`不允许写入 runtime.env 的键：${key}`);
    }
    merged.set(key, value);
  }
  writeRuntimeEnvValues(merged);
  return merged;
}

/**
 * 配置版本号：向导写入的键的稳定哈希（排序后，键序无关）。
 *
 * 用途：页面同时拿到 `configRev`（文件内容）与 `loadedRev`（进程启动时读到的），
 * 两者不等即「已保存，待重启生效」——比一个布尔 marker 可验证。
 */
export function configRevOf(values: Map<string, string>): string {
  const keys: string[] = [...RUNTIME_ENV_WIZARD_KEYS].sort();
  const parts: string[] = [];
  for (const key of keys) {
    const value: string | undefined = values.get(key);
    if (value !== undefined) parts.push(`${key}=${value}`);
  }
  if (parts.length === 0) return '';
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16);
}

/** 该键是否构成「向导已开始配置」的信号（SESSION_SECRET 自动生成不算） */
export function isSetupSignalKey(key: RuntimeEnvKey): boolean {
  return !NOT_A_SETUP_SIGNAL.includes(key);
}

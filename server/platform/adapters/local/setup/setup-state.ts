import { randomBytes } from 'crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import type { SetupState } from '@shared/setup-status';
import { isSetupState } from '@shared/setup-status';
import { isSampleSecret } from '@shared/sample-secret';
import {
  configRevOf,
  isSetupSignalKey,
  mergeRuntimeEnv,
  readRuntimeEnvValues,
  runtimeEnvDir,
  type RuntimeEnvKey,
} from './runtime-env';
import { readAccounts } from '../local-session';

const logger = new Logger('SetupState');

export const SETUP_STATE_FILENAME = 'setup-state.json';
export const SETUP_TOKEN_FILENAME = 'setup-token';

/**
 * 判定「已初始化」的最小配置集：缺任一项都进不了业务（LLM 调用必失败）。
 * `LLM_API_KEY` 不在其中：无鉴权的自部署 vLLM/Ollama 允许 key 留空。
 */
export const SETUP_REQUIRED_KEYS: RuntimeEnvKey[] = [
  'LLM_BASE_URL',
  'LLM_CHAT_MODEL',
  'LLM_EMBED_MODEL',
];

export interface SetupStateRecord {
  state: SetupState;
  startedAt?: string;
  completedAt?: string;
  configRev?: string;
  appVersion?: string;
  wizardVersion?: string;
}

export function setupStatePath(): string {
  return join(runtimeEnvDir(), SETUP_STATE_FILENAME);
}

export function setupTokenPath(): string {
  return join(runtimeEnvDir(), SETUP_TOKEN_FILENAME);
}

/** 向导关闭开关（合规场景：客户机不允许 Web 改配置） */
export function wizardDisabled(): boolean {
  return (process.env.SETUP_WIZARD ?? '').trim().toLowerCase() === 'off';
}

export function readSetupStateFile(): SetupStateRecord | null {
  const path: string = setupStatePath();
  if (!existsSync(path)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Partial<SetupStateRecord>;
    if (typeof record.state !== 'string' || !isSetupState(record.state)) {
      logger.warn(`setup-state.json 的 state 非法（${String(record.state)}），按未初始化处理`);
      return null;
    }
    return { ...record, state: record.state };
  } catch (error: unknown) {
    logger.warn(
      `setup-state.json 无法解析，按未初始化处理：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
}

export function writeSetupState(record: SetupStateRecord): void {
  const dir: string = runtimeEnvDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target: string = setupStatePath();
  const tmp: string = `${target}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, target);
  chmodSync(target, 0o600);
  invalidateSetupStateCache();
  if (record.state === 'initialized') {
    // 写盘成功即定稿：即使后续读文件失败（权限/挂载抖动），本进程也不再退回未初始化。
    resolvedOverride = 'initialized';
  }
}

export function missingRequiredFromValues(
  values: Map<string, string>,
): string[] {
  return SETUP_REQUIRED_KEYS.filter(
    (key: RuntimeEnvKey): boolean => (values.get(key) ?? '').trim().length === 0,
  );
}

/** 面向「当前进程实际生效的配置」——.env 与 runtime.env 合并后的结果 */
export function missingRequiredFromProcess(): string[] {
  return SETUP_REQUIRED_KEYS.filter(
    (key: RuntimeEnvKey): boolean =>
      (process.env[key] ?? '').trim().length === 0,
  );
}

function hasWizardSignal(values: Map<string, string>): boolean {
  for (const key of values.keys()) {
    if (isSetupSignalKey(key as RuntimeEnvKey)) return true;
  }
  return false;
}

/**
 * 三态判定（单点）。
 *
 * 铁律（v1.60.1 修 P0）：只把 `runtime.env` / `setup-state.json` 当信号会让**所有存量部署**
 * （`.env` 里已配好 `CONSOLE_USERS` + `LLM_*`、没有 runtime.env）瞬间变成向导模式、
 * `/api/*` 全部 503。因此已配置的存量信号必须计入：
 *
 * 1. `setup-state.json.state === 'initialized'`——向导写完的硬信号；
 * 2. `runtime.env` 关键键齐全——手工或向导写全；
 * 3. `CONSOLE_USERS` 非空——存量部署手工配过账号，最强信号；
 * 4. `banks` 有行——已有数据（需 DB，见 `resolveSetupState`）。
 *
 * 明确**不**把 `LLM_*` 当信号：`env.example` 自带示例值，一算信号向导永远不出现。
 * `banks` 为空**不**构成 uninitialized：空库是合法终态，否则客户清库后会被弹回向导
 * 覆盖线上配置。
 */
export type SetupStateProbe = SetupState | 'undetermined';

/** banks 存在性探针；null = DB 不可达 */
export interface BankProbe {
  hasAnyBank(): Promise<boolean | null>;
}

/** 存量部署信号：手工配过账号（解析失败按未配置） */
export function hasConfiguredAccounts(): boolean {
  if ((process.env.CONSOLE_USERS ?? '').trim().length === 0) return false;
  try {
    return readAccounts().length > 0;
  } catch {
    return false;
  }
}

/** 只看文件与进程环境即可定稿的部分；'undetermined' = 需查库才能定 */
export function resolveSetupStateStatic(): SetupStateProbe {
  const record: SetupStateRecord | null = readSetupStateFile();
  if (record !== null && record.state === 'initialized') return 'initialized';

  const values: Map<string, string> = readRuntimeEnvValues();
  const wizardSignal: boolean = hasWizardSignal(values);
  if (wizardSignal && missingRequiredFromValues(values).length === 0) {
    return 'initialized';
  }
  if (hasConfiguredAccounts()) return 'initialized';

  if (record !== null && record.state === 'configuring') return 'configuring';
  if (wizardSignal) return 'configuring';
  return 'undetermined';
}

let resolvedOverride: SetupState | null = null;

/** 记录一次带库探测的定稿结论（守卫只读内存，不查库） */
export function rememberResolvedState(state: SetupState): void {
  resolvedOverride = state;
  stateCache = null;
}

/**
 * 定稿判定（启动与 `GET /api/setup/status` 用；请求路径请用 `cachedSetupState()`）。
 *
 * 文件/环境不足以定稿时才查 `banks`：有行 = 已在使用；空表 = 未初始化；
 * **DB 不可达按已初始化**（fail-closed）——宁可少弹一次向导，也不能把正常部署挡在 503 后面。
 */
export async function resolveSetupState(probe: BankProbe): Promise<SetupState> {
  const staticState: SetupStateProbe = resolveSetupStateStatic();
  if (staticState !== 'undetermined') {
    rememberResolvedState(staticState);
    return staticState;
  }

  let hasBanks: boolean | null = null;
  try {
    hasBanks = await probe.hasAnyBank();
  } catch {
    hasBanks = null;
  }
  const state: SetupState = hasBanks === false ? 'uninitialized' : 'initialized';
  rememberResolvedState(state);
  return state;
}

interface StateCacheEntry {
  at: number;
  state: SetupState;
}

const STATE_CACHE_TTL_MS = 2000;
let stateCache: StateCacheEntry | null = null;

/**
 * 请求路径用的缓存判定（每请求读两个小文件没必要）。
 *
 * TTL 2 秒：向导写完配置后同一进程内最多 2 秒就能看到新状态；
 * 关键路径（启动、status 接口）直接调 `resolveSetupState()` 拿实时值。
 */
export function cachedSetupState(): SetupState {
  const now: number = Date.now();
  if (stateCache !== null && now - stateCache.at < STATE_CACHE_TTL_MS) {
    return stateCache.state;
  }
  const staticState: SetupStateProbe = resolveSetupStateStatic();
  // 文件/环境能定稿就实时算；否则用启动时那次带库探测的结论；
  // 两者都没有（启动探测未跑）按已初始化 —— 不能因为「还没判定」把业务接口打成 503。
  const state: SetupState =
    staticState !== 'undetermined'
      ? staticState
      : (resolvedOverride ?? 'initialized');
  stateCache = { at: now, state };
  return state;
}

/**
 * 请求路径用的「已初始化」判定：**先绕过 2 秒缓存**读一次状态文件。
 *
 * 为什么不能只看 `cachedSetupState()`：apply 成功到下一次请求可能在同一秒内，
 * 任何缓存残留都会把「已完成」误报成「未解锁」（v1.62.0 现场：重复 apply
 * 返回 401 unlock_required 而不是 409 already_initialized）。
 */
export function effectiveSetupState(): SetupState {
  const record: SetupStateRecord | null = readSetupStateFile();
  if (record !== null && record.state === 'initialized') return 'initialized';
  return cachedSetupState();
}

export function invalidateSetupStateCache(): void {
  stateCache = null;
  resolvedOverride = null;
}

export function isSetupPending(): boolean {
  return cachedSetupState() !== 'initialized';
}

/**
 * `SESSION_SECRET` 兜底：缺失时生成并写入 runtime.env。
 *
 * 为什么必须落文件：只在内存里生成会让每次重启换密钥 → 所有会话立刻失效。
 * 为什么不是启动即抛（旧行为）：那会让「未配置 LLM 的首次部署」直接 exit，
 * 向导连入口都没有。
 */
export function ensureSessionSecret(): { generated: boolean } {
  const current: string = (process.env.SESSION_SECRET ?? '').trim();
  if (current.length > 0) {
    // 公开在 env.example 里的示例值（change-me-* 之类）等于把会话签名密钥公开出去，
    // 任何人都能伪造登录 cookie：启动期直接拒绝，而不是照单全收。
    if (isSampleSecret(current)) {
      throw new Error(
        'SESSION_SECRET 使用了示例值（change-me-* / password 等）：请改成随机串（openssl rand -base64 32），或留空让系统自动生成',
      );
    }
    return { generated: false };
  }
  // 启动顺序正常情况下 loadRuntimeEnv 已经把文件值写进 process.env；
  // 这里再读一次文件，保证「先调本函数再加载环境」的调用方也不会换掉已有密钥。
  const fromFile: string = (readRuntimeEnvValues().get('SESSION_SECRET') ?? '').trim();
  if (fromFile.length > 0) {
    process.env.SESSION_SECRET = fromFile;
    return { generated: false };
  }
  const secret: string = randomBytes(32).toString('base64url');
  mergeRuntimeEnv({ SESSION_SECRET: secret });
  process.env.SESSION_SECRET = secret;
  invalidateSetupStateCache();
  logger.warn(
    '未提供 SESSION_SECRET：已在 runtime.env 生成随机密钥（重启后保持，不打印明文）',
  );
  return { generated: true };
}

export function readSetupToken(): string | null {
  const path: string = setupTokenPath();
  if (!existsSync(path)) return null;
  const token: string = readFileSync(path, 'utf8').trim();
  return token.length > 0 ? token : null;
}

/**
 * 首次启动的一次性解锁 token（只有在状态非 initialized 且向导未关闭时生成）。
 *
 * 状态由调用方传入（`main.local.ts` 已完成带库探测），本函数不再自行判定：
 * 存量部署必须一条 token 都不落盘、一行 `[SETUP_URL_TOKEN]` 都不打。
 */
export function ensureSetupToken(state: SetupState): string | null {
  if (wizardDisabled() || state === 'initialized') return null;

  const preset: string = (process.env.SETUP_URL_TOKEN ?? '').trim();
  if (preset.length > 0) return preset;

  const existing: string | null = readSetupToken();
  if (existing !== null) return existing;

  const token: string = randomBytes(32).toString('base64url');
  try {
    mkdirSync(runtimeEnvDir(), { recursive: true, mode: 0o700 });
    const path: string = setupTokenPath();
    writeFileSync(path, `${token}\n`, { mode: 0o600 });
    chmodSync(path, 0o600);
  } catch (error: unknown) {
    logger.error(
      `向导 token 落盘失败（目录不可写？）已跳过：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
  return token;
}

/** 初始化完成后立刻失效：删文件 + 清缓存，避免残留 token 继续可用 */
export function clearSetupToken(): void {
  try {
    rmSync(setupTokenPath(), { force: true });
  } catch (error: unknown) {
    logger.warn(
      `删除向导 token 失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 当前 runtime.env 的配置版本（供 status 与向导对比 loadedRev） */
export function currentConfigRev(): string {
  return configRevOf(readRuntimeEnvValues());
}

/** 进程启动时加载到的版本（由 runtime.env 的 CONFIG_REV 提供） */
export function loadedConfigRev(): string {
  return (process.env.CONFIG_REV ?? '').trim();
}

import { createHash, timingSafeEqual } from 'node:crypto';
import { readIntEnv } from '@server/common/utils/env';
import type { SetupState } from '@shared/setup-status';
import type { WizardAccessCode } from '@shared/setup-wizard';
import { SETUP_TOKEN_HEADER } from '../setup-write.guard';

export { SETUP_TOKEN_HEADER };

const MAX_ENTRIES = 500;
const DEFAULT_MAX_ATTEMPTS = 6;
const DEFAULT_LOCK_MS = 30 * 60 * 1000;

export interface WizardLimitState {
  failures: number;
  lockedUntil: number;
  lastFailureAt: number;
}

/**
 * 解锁失败闸门（按来源 IP）。
 *
 * 为什么用内存：单容器自部署只有一个进程，内存计数足够；FaaS 多实例下退化成
 * 「每个实例各自计数」，仍能挡住暴力试 token（token 是 32 字节随机串，本身不可枚举）。
 * 为什么不落盘：重启清零是期望行为——运维重启后应当能重试。
 */
export class WizardAttemptLimiter {
  private readonly entries = new Map<string, WizardLimitState>();

  constructor(private readonly nowMs: () => number = Date.now) {}

  maxAttempts(): number {
    return Math.max(
      1,
      readIntEnv('SETUP_WIZARD_MAX_ATTEMPTS', DEFAULT_MAX_ATTEMPTS, true),
    );
  }

  lockMs(): number {
    return Math.max(1000, readIntEnv('SETUP_WIZARD_LOCK_MS', DEFAULT_LOCK_MS, true));
  }

  remainingLockMs(key: string): number {
    const entry: WizardLimitState | undefined = this.entries.get(key);
    if (entry === undefined) return 0;
    const left: number = entry.lockedUntil - this.nowMs();
    return left > 0 ? left : 0;
  }

  fail(key: string): { locked: boolean; retryAfterMs: number } {
    const now: number = this.nowMs();
    const entry: WizardLimitState = this.entries.get(key) ?? {
      failures: 0,
      lockedUntil: 0,
      lastFailureAt: 0,
    };
    entry.failures += 1;
    entry.lastFailureAt = now;
    if (entry.failures >= this.maxAttempts()) {
      entry.lockedUntil = now + this.lockMs();
      // 锁定期满后重新计数：否则一次锁死就永久锁死
      entry.failures = 0;
    }
    this.entries.set(key, entry);
    this.prune();
    const left: number = entry.lockedUntil - now;
    return { locked: left > 0, retryAfterMs: left > 0 ? left : 0 };
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  private prune(): void {
    if (this.entries.size <= MAX_ENTRIES) return;
    const sorted: [string, WizardLimitState][] = [...this.entries.entries()].sort(
      (a: [string, WizardLimitState], b: [string, WizardLimitState]): number =>
        a[1].lastFailureAt - b[1].lastFailureAt,
    );
    for (const [key] of sorted.slice(0, this.entries.size - MAX_ENTRIES)) {
      this.entries.delete(key);
    }
  }
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** 常量时间比较；任一为空直接 false（避免 timingSafeEqual 抛错） */
export function tokenMatches(provided: string, expected: string): boolean {
  if (provided.length === 0 || expected.length === 0) return false;
  const left: Buffer = digest(provided);
  const right: Buffer = digest(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface WizardAccessInput {
  wizardDisabled: boolean;
  state: SetupState;
  tokenHeader: string | undefined;
  /** 预置 SETUP_URL_TOKEN 或落盘 token；都没有 = 无法解锁 */
  expectedToken: string | null;
  locked: boolean;
  retryAfterMs: number;
}

export type WizardAccessDecision =
  | { allowed: true }
  | {
      allowed: false;
      status: 401 | 403 | 409 | 429 | 503;
      code: WizardAccessCode;
      message: string;
      retryAfterMs?: number;
    };

/**
 * 向导写接口的放行判定（纯函数，可单测）。
 *
 * 顺序刻意如此（v1.62.0 调整）：
 * 1. **已初始化最优先**——重复 apply 必须是 409 `already_initialized`，
 *    且**不要求 token**（token 在初始化成功时已被销毁，先查解锁会得到 401）；
 * 2. 关闭开关次之——`SETUP_WIZARD=off` 是合规场景，不该先要求 token；
 * 3. 锁定优先于 token 校验——锁定期内即便带对 token 也不放行，
 *    否则限流可被「带对 token 的那一次」绕过（说明来源已不可信）。
 */
export function decideWizardAccess(
  input: WizardAccessInput,
): WizardAccessDecision {
  if (input.state === 'initialized') {
    return {
      allowed: false,
      status: 409,
      code: 'already_initialized',
      message:
        '已完成初始化；如需改配置请编辑 config/runtime.env 后重启，或用 /setup 部署体检',
    };
  }
  if (input.wizardDisabled) {
    return {
      allowed: false,
      status: 403,
      code: 'wizard_disabled',
      message:
        '安装向导已关闭（SETUP_WIZARD=off）：请直接编辑 deploy/docker/.env 或 config/runtime.env',
    };
  }
  if (input.locked) {
    const minutes: number = Math.max(1, Math.ceil(input.retryAfterMs / 60000));
    return {
      allowed: false,
      status: 429,
      code: 'too_many_attempts',
      message: `解锁失败次数过多，请 ${String(minutes)} 分钟后再试`,
      retryAfterMs: input.retryAfterMs,
    };
  }
  const expected: string = (input.expectedToken ?? '').trim();
  if (expected.length === 0) {
    return {
      allowed: false,
      status: 503,
      code: 'token_unavailable',
      message:
        '向导 token 不可用：config 目录不可写且未预置 SETUP_URL_TOKEN，请检查卷权限或改用环境变量预置',
    };
  }
  const provided: string = (input.tokenHeader ?? '').trim();
  if (provided.length === 0) {
    return {
      allowed: false,
      status: 401,
      code: 'unlock_required',
      message: `需要解锁：请求头 ${SETUP_TOKEN_HEADER} 传启动日志里的 [SETUP_URL_TOKEN]（或网址 ?t= 参数）`,
    };
  }
  if (!tokenMatches(provided, expected)) {
    return {
      allowed: false,
      status: 401,
      code: 'invalid_token',
      message: '解锁 token 不正确',
    };
  }
  return { allowed: true };
}

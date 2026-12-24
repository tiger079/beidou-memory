import { HttpException, HttpStatus, Logger } from '@nestjs/common';

/**
 * 自部署登录限流（固定窗口 + 锁定）。
 *
 * 为什么需要：`POST /api/auth/login` 是共享口令入口，自部署形态没有任何外围
 * 网关做限流，公网暴露时可被无成本爆破。
 *
 * 规则（按 `IP + 账号` 组合计数）：
 * - 60 秒窗口内累计失败 5 次 → 锁 30 分钟，期间一律 429；
 * - 登录成功即清零；
 * - 失败日志只记 IP 与账号，**不记口令**（口令进了日志就等于泄露）。
 *
 * 单进程内存计数：自部署是单实例（compose 一个 app 容器），重启即清零是可接受的
 * ——限流的目的不是持久审计，而是把在线爆破成本抬到不可行。
 */
const WINDOW_MS = 60_000;
const MAX_FAILURES_PER_WINDOW = 5;
const LOCK_MS = 30 * 60_000;
const MAX_TRACKED_KEYS = 2_000;

interface AttemptState {
  failures: number;
  windowStartedAt: number;
  lockedUntil: number;
}

function throttleKey(ip: string, username: string): string {
  return `${ip}|${username.trim().toLowerCase()}`;
}

export class LoginThrottle {
  private readonly logger = new Logger('LoginThrottle');
  private readonly states = new Map<string, AttemptState>();

  /** 超限直接抛 429；由全局异常过滤器转成 `{ error: {...} }` 结构 */
  assertAllowed(ip: string, username: string, now: number = Date.now()): void {
    const state = this.states.get(throttleKey(ip, username));
    if (state === undefined) return;
    if (state.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((state.lockedUntil - now) / 1000);
      throw new HttpException(
        `登录失败次数过多，请 ${Math.ceil(retryAfterSeconds / 60)} 分钟后重试`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  recordFailure(ip: string, username: string, now: number = Date.now()): void {
    this.prune(now);
    const key = throttleKey(ip, username);
    const previous = this.states.get(key);
    const base: AttemptState =
      previous !== undefined && now - previous.windowStartedAt <= WINDOW_MS
        ? previous
        : { failures: 0, windowStartedAt: now, lockedUntil: 0 };
    base.failures += 1;
    if (base.failures >= MAX_FAILURES_PER_WINDOW) {
      base.lockedUntil = now + LOCK_MS;
      this.logger.warn(
        `登录失败次数超限，锁定 30 分钟 ip=${ip} username=${username} failures=${base.failures}`,
      );
    } else {
      this.logger.warn(
        `登录失败 ip=${ip} username=${username} failures=${base.failures}/${MAX_FAILURES_PER_WINDOW}`,
      );
    }
    this.states.set(key, base);
  }

  recordSuccess(ip: string, username: string): void {
    this.states.delete(throttleKey(ip, username));
  }

  /** 仅供自测/诊断：当前跟踪的键数量 */
  size(): number {
    return this.states.size;
  }

  reset(): void {
    this.states.clear();
  }

  private prune(now: number): void {
    if (this.states.size < MAX_TRACKED_KEYS) return;
    for (const [key, state] of this.states) {
      if (state.lockedUntil <= now && now - state.windowStartedAt > LOCK_MS) {
        this.states.delete(key);
      }
    }
  }
}

export const loginThrottle = new LoginThrottle();

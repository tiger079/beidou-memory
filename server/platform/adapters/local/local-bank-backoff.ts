/**
 * 技能扫描的按库退避（纯内存、无外部依赖，便于单测）。
 *
 * 为什么需要：一个**持续失败**的库如果总是排在最前面（例如它最早有未处理轨迹），
 * 每轮扫描都会占掉一个名额，其它库永远轮不到 —— 这就是 v1.55.2 的 P1-7「饿死」。
 *
 * 规则：
 * - 单个库失败后进入冷却（60s × 连续失败次数，上限 30 分钟），冷却期内跳过；
 * - 连续失败达到 `SKILL_SCAN_SKIP_AFTER` 次时由调用方告警（本模块只报告状态）；
 * - 成功一次即清空该库的失败记录。
 *
 * 状态只在本进程内：自部署是单实例（compose 一个 app 容器），重启清零可接受；
 * 不落库是因为 task_episodes 没有失败列，为一个退避信号加表得不偿失。
 */

export const SKILL_SCAN_SKIP_AFTER = 3;
const BASE_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 30 * 60_000;

export interface BankScanFailureState {
  failures: number;
  lastError: string;
  skipUntil: number;
}

export class BankScanBackoff {
  private readonly states = new Map<string, BankScanFailureState>();

  shouldSkip(bankId: string, now: number = Date.now()): boolean {
    const state = this.states.get(bankId);
    if (state === undefined) return false;
    return state.skipUntil > now;
  }

  recordFailure(
    bankId: string,
    error: unknown,
    now: number = Date.now(),
  ): BankScanFailureState {
    const previous = this.states.get(bankId);
    const failures: number = (previous?.failures ?? 0) + 1;
    const cooldown: number = Math.min(
      BASE_COOLDOWN_MS * failures,
      MAX_COOLDOWN_MS,
    );
    const state: BankScanFailureState = {
      failures,
      lastError: error instanceof Error ? error.message : String(error),
      skipUntil: now + cooldown,
    };
    this.states.set(bankId, state);
    return state;
  }

  recordSuccess(bankId: string): void {
    this.states.delete(bankId);
  }

  stateOf(bankId: string): BankScanFailureState | undefined {
    return this.states.get(bankId);
  }

  reset(): void {
    this.states.clear();
  }
}

import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { readBoolEnv } from '@server/common/utils/env';

const logger = new Logger('SetupAutoRestart');

/** apply 的响应必须先落地：页面要拿到结果才会去轮询状态 */
export const AUTO_RESTART_DELAY_MS = 1500;

export type AutoRestartMode = 'on' | 'off';

export interface AutoRestartPlan {
  auto: boolean;
  delayMs: number;
}

export interface AutoRestartModeInput {
  /** 单测可显式关掉守卫；缺省读 `process.argv` 里的 `--test` */
  testRun?: boolean;
  /** 是否在容器内；缺省看 `/.dockerenv` */
  container?: boolean;
}

function inContainer(): boolean {
  return existsSync('/.dockerenv');
}

/**
 * 自动重启开关。
 *
 * 显式 `SETUP_AUTO_RESTART` 优先；未配置时只在容器内开启——裸进程（`npm start`
 * 或 `node dist/server/main.local.js`）没有重启策略，主动退出就真起不来了，
 * 这种情况交给页面提示手工重启。
 *
 * 单测运行器（`node --test`）一律 off：测试进程也跑在容器里，否则 apply 用例
 * 会在 1.5 秒后把测试运行器一起杀掉。
 */
export function autoRestartMode(input: AutoRestartModeInput = {}): AutoRestartMode {
  const testRun: boolean = input.testRun ?? process.argv.includes('--test');
  if (testRun) return 'off';
  const raw: string = (process.env.SETUP_AUTO_RESTART ?? '').trim();
  if (raw.length > 0) return readBoolEnv('SETUP_AUTO_RESTART', false) ? 'on' : 'off';
  const container: boolean = input.container ?? inContainer();
  return container ? 'on' : 'off';
}

export function planAutoRestart(mode: AutoRestartMode): AutoRestartPlan {
  if (mode === 'on') return { auto: true, delayMs: AUTO_RESTART_DELAY_MS };
  return { auto: false, delayMs: 0 };
}

/**
 * 延迟退出进程，由容器重启策略（compose 里 `app: restart: unless-stopped`）拉起。
 *
 * `exit` 可注入：单测断言「会不会退出、退几次」而不真的杀测试进程。
 */
export function scheduleAutoRestart(
  plan: AutoRestartPlan,
  exit: (code: number) => void = (code: number): void => process.exit(code),
): void {
  if (!plan.auto) return;
  const timer: NodeJS.Timeout = setTimeout((): void => {
    logger.warn(
      `[setup] 配置已落盘，${String(plan.delayMs)}ms 后退出进程，由容器重启策略拉起新进程`,
    );
    exit(0);
  }, plan.delayMs);
  timer.unref();
}

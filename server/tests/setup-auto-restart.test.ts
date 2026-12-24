/**
 * 自动重启（apply 后主动退出、容器重启策略拉起）纯逻辑单测。
 *
 * 重点不是「等 1.5 秒」，而是三件事：
 * 1. 显式 `SETUP_AUTO_RESTART` 优先于容器探测；未配置时容器内 on、容器外 off；
 * 2. 单测运行器强制 off（否则 apply 用例会杀掉测试进程）；
 * 3. `scheduleAutoRestart` 在 off 时不退出、在 on 时延迟后退出且只退一次。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_RESTART_DELAY_MS,
  autoRestartMode,
  planAutoRestart,
  scheduleAutoRestart,
} from '@server/platform/adapters/local/setup/auto-restart';

function withEnv(value: string | undefined, run: () => void): void {
  const saved: string | undefined = process.env.SETUP_AUTO_RESTART;
  try {
    if (value === undefined) delete process.env.SETUP_AUTO_RESTART;
    else process.env.SETUP_AUTO_RESTART = value;
    run();
  } finally {
    if (saved === undefined) delete process.env.SETUP_AUTO_RESTART;
    else process.env.SETUP_AUTO_RESTART = saved;
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

test('autoRestartMode：显式值优先，未配置时按容器判定', () => {
  withEnv('on', () => {
    assert.equal(autoRestartMode({ testRun: false, container: false }), 'on');
  });
  withEnv('ON', () => {
    assert.equal(autoRestartMode({ testRun: false, container: false }), 'on');
  });
  withEnv('off', () => {
    assert.equal(autoRestartMode({ testRun: false, container: true }), 'off');
  });
  withEnv('', () => {
    assert.equal(autoRestartMode({ testRun: false, container: true }), 'on');
    assert.equal(autoRestartMode({ testRun: false, container: false }), 'off');
  });
});

test('autoRestartMode：测试运行器下强制 off，不受容器与显式值影响', () => {
  withEnv('on', () => {
    assert.equal(autoRestartMode({ testRun: true, container: true }), 'off');
  });
});

test('planAutoRestart：只有 on 才安排退出', () => {
  assert.deepEqual(planAutoRestart('on'), {
    auto: true,
    delayMs: AUTO_RESTART_DELAY_MS,
  });
  assert.deepEqual(planAutoRestart('off'), { auto: false, delayMs: 0 });
});

test('scheduleAutoRestart：off 不退出；on 延迟后退出一次且退出码 0', async () => {
  const codes: number[] = [];
  scheduleAutoRestart({ auto: false, delayMs: 5 }, (code: number): void => {
    codes.push(code);
  });
  await sleep(40);
  assert.deepEqual(codes, []);

  scheduleAutoRestart({ auto: true, delayMs: 10 }, (code: number): void => {
    codes.push(code);
  });
  await sleep(80);
  assert.deepEqual(codes, [0]);
});

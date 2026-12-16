import { useEffect, useState } from 'react';
import { getSetupStatus } from '@client/src/api/setup-wizard';

export type RestartProbePhase = 'waiting' | 'restarted' | 'timeout';

const POLL_INTERVAL_MS = 1000;
const POLL_TIMEOUT_MS = 60_000;

/**
 * 判定「重启完成」需要的连续命中次数（v1.92.1）。
 *
 * 只听一次就跳会让前端落在服务刚起来、还没稳定的瞬间去拉懒加载 chunk
 * （真实事故：`LoginPage-*.js` 拉失败，浏览器把失败结果缓存住，用户得手动刷新）。
 * 连续两次一致即认为端口已经在稳定应答。
 */
const CONFIRMATIONS_REQUIRED = 2;

/**
 * 轮询 `GET /api/setup/status`，直到 `loadedRev === configRev` 且连续命中。
 *
 * 重启窗口内连接会被拒绝（进程已退出、新进程还没监听），这类错误必须静默重试，
 * 不能当成失败弹提示。60s 仍未一致就判定「没有自动重启」交给页面回退。
 */
export function useSetupRestartProbe(input: {
  enabled: boolean;
  configRev: string;
}): RestartProbePhase {
  const [phase, setPhase] = useState<RestartProbePhase>('waiting');

  useEffect(() => {
    if (!input.enabled) return;
    let cancelled = false;
    let timer: number | undefined;
    let confirmations = 0;
    const startedAt: number = Date.now();

    const tick = async (): Promise<void> => {
      if (cancelled) return;
      if (Date.now() - startedAt >= POLL_TIMEOUT_MS) {
        setPhase('timeout');
        return;
      }
      try {
        const availability = await getSetupStatus();
        if (cancelled) return;
        const status = availability.status;
        const loaded: string =
          availability.available && status !== null ? status.loadedRev.trim() : '';
        const matched: boolean =
          loaded.length > 0 &&
          status !== null &&
          status.state === 'initialized' &&
          loaded === status.configRev;
        confirmations = matched ? confirmations + 1 : 0;
        if (confirmations >= CONFIRMATIONS_REQUIRED) {
          setPhase('restarted');
          return;
        }
      } catch {
        // 重启窗口内的连接失败 / 5xx 都属于预期，继续等
        confirmations = 0;
      }
      if (cancelled) return;
      timer = window.setTimeout((): void => {
        void tick();
      }, POLL_INTERVAL_MS);
    };

    void tick();
    return (): void => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [input.enabled, input.configRev]);

  return phase;
}

import { useEffect, useState } from 'react';
import {
  decideQuality,
  QUALITY_PROFILES,
  type QualityLayer,
  type QualityReason,
  type VisualQuality,
} from '@client/src/components/quality-policy';

export type { QualityLayer, QualityReason, VisualQuality };

const QUALITY_RANK: Record<VisualQuality, number> = { static: 0, low: 1, high: 2 };

const SAMPLE_MS = 1_000;
const SAMPLE_COUNT = 3;
/**
 * 降档后多久重测一次：原来 `settled=true` 一锤定音，一次 load/切页造成的瞬时低帧
 * 会让背景永久静止（v1.94.3 线上「背景怎么不动了」的直接成因之一）。
 *
 * `static` 用 5s：停帧时画面本来就没了，采样只是计数（3 窗 ≈3s），而用户对「背景不动」
 * 的容忍度是以秒计的（v1.94.5 实测：30s 间隔会让真实 60fps 的机器卡在 static 半分钟）。
 * `low` 仍在动，30s 一次足够。
 */
const RECHECK_MS: Record<VisualQuality, number> = { static: 5_000, low: 30_000, high: 0 };

const median = (values: number[]): number => {
  const sorted = [...values].sort((a: number, b: number) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
};

export interface AdaptiveQualityState {
  quality: VisualQuality;
  /** 最近一次采样的中位数 fps；还没采满一轮时为 null */
  fps: number | null;
  reason: QualityReason;
}

/**
 * 每秒采样一次、连续三次取中位数，按 `layer` 的档位规则判 high/low/static。
 *
 * - **档位阈值分层**：装饰层（背景星野）<10fps 连续两次才停帧，内容层（星座图）维持
 *   <35fps 停帧；见 `quality-policy.ts`。
 * - **可回升且不横跳**：降到 low/static 后每 `RECHECK_MS` 重测一轮；从 static 回到 low 后
 *   `staticCooldownMs` 内不再允许掉回 static（否则在停帧线上下反复进出）。
 * - 后台标签页不计数，`visibilitychange` 时清空当前窗口。
 * - rAF 采样循环与画质无关地一直跑（只是计数），这样 static 期间也能测到「现在流畅了吗」。
 */
export const useAdaptiveQuality = (
  enabled: boolean,
  layer: QualityLayer = 'content',
): AdaptiveQualityState => {
  const [state, setState] = useState<AdaptiveQualityState>(() =>
    enabled
      ? { quality: 'high', fps: null, reason: 'measuring' }
      : { quality: 'static', fps: null, reason: 'motion-off' },
  );

  useEffect(() => {
    if (!enabled) {
      setState({ quality: 'static', fps: null, reason: 'motion-off' });
      return;
    }

    const profile = QUALITY_PROFILES[layer];
    let quality: VisualQuality = 'high';
    let lowStreak = 0;
    setState({ quality: 'high', fps: null, reason: 'measuring' });

    let raf = 0;
    let frames = 0;
    let windowStartedAt = 0;
    let samples: number[] = [];
    let nextProbeAt = 0;
    let cooldownUntil = 0;

    const tick = (now: number): void => {
      if (document.hidden) {
        frames = 0;
        windowStartedAt = 0;
      } else {
        if (nextProbeAt !== 0 && now >= nextProbeAt) {
          nextProbeAt = 0;
          samples = [];
          frames = 0;
          windowStartedAt = 0;
        }
        if (nextProbeAt === 0) {
          if (windowStartedAt === 0) windowStartedAt = now;
          frames += 1;
          const elapsed = now - windowStartedAt;
          if (elapsed >= SAMPLE_MS) {
            samples.push((frames * 1_000) / elapsed);
            if (samples.length > SAMPLE_COUNT) samples.shift();
            frames = 0;
            windowStartedAt = now;
            if (samples.length >= SAMPLE_COUNT) {
              const fps = Math.round(median(samples));
              const before = quality;
              const decision = decideQuality(
                quality,
                fps,
                profile,
                lowStreak,
                now < cooldownUntil,
              );
              quality = decision.quality;
              lowStreak = decision.lowStreak;
              if (before === 'static' && quality !== 'static') {
                cooldownUntil = now + profile.staticCooldownMs;
              }
              const reason: QualityReason =
                quality === 'static'
                  ? 'static-fps'
                  : quality === 'low'
                    ? 'low-fps'
                    : 'stable';
              setState({ quality, fps, reason });
              samples = [];
              // 升档了就继续连续采样（不等 30s，避免刚回升又错过下一次抖动）；
              // 降过档则隔一段时间再测，够回升又不过度开销
              if (QUALITY_RANK[quality] > QUALITY_RANK[before]) {
                nextProbeAt = 0;
              } else if (quality !== 'high') {
                nextProbeAt = now + RECHECK_MS[quality];
              }
            }
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = (): void => {
      frames = 0;
      windowStartedAt = 0;
      samples = [];
      if (!document.hidden) nextProbeAt = 0;
    };

    raf = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, layer]);

  return state;
};

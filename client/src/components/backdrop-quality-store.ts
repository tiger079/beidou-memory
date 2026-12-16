import { useMemo, useSyncExternalStore } from 'react';
import type {
  QualityReason,
  VisualQuality,
} from '@client/src/components/quality-policy';

/**
 * 背景星野当前的画质档位（v1.94.4）。
 *
 * 为什么要有这个 store：画质判定发生在 `AppBackdrop` 内部（它才知道自己跑了多少帧），
 * 而设置页要把结论说出来（「背景画质：低（最近采样 28fps）」）——v1.94.3 之前用户
 * 只能看到背景突然停住，无从知道是自适应降档。这里只做发布/订阅，不含任何判定逻辑。
 */
export interface BackdropQualityReport {
  quality: VisualQuality;
  fps: number | null;
  reason: QualityReason;
}

const IDLE: BackdropQualityReport = { quality: 'high', fps: null, reason: 'measuring' };

let current: BackdropQualityReport = IDLE;
const listeners = new Set<() => void>();

export function publishBackdropQuality(next: BackdropQualityReport): void {
  if (
    current.quality === next.quality &&
    current.fps === next.fps &&
    current.reason === next.reason
  ) {
    return;
  }
  current = next;
  listeners.forEach((listener: () => void) => listener());
}

export function subscribeBackdropQuality(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 快照用字符串，保证 `useSyncExternalStore` 每次都拿到同一个引用 */
export function getBackdropQualitySnapshot(): string {
  return `${current.quality}|${current.fps ?? '-'}|${current.reason}`;
}

const SERVER_SNAPSHOT = 'high|-|measuring';

function parseSnapshot(snapshot: string): BackdropQualityReport {
  const [quality, fps, reason] = snapshot.split('|');
  const parsedFps: number | null = fps === '-' ? null : Number(fps);
  return {
    quality: quality === 'low' || quality === 'static' ? quality : 'high',
    fps: parsedFps !== null && Number.isFinite(parsedFps) ? parsedFps : null,
    reason: (reason ?? 'measuring') as QualityReason,
  };
}

export const useBackdropQualityReport = (): BackdropQualityReport => {
  const snapshot = useSyncExternalStore(
    subscribeBackdropQuality,
    getBackdropQualitySnapshot,
    () => SERVER_SNAPSHOT,
  );
  return useMemo(() => parseSnapshot(snapshot), [snapshot]);
};

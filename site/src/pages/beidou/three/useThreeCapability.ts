import { useCallback, useEffect, useState } from 'react';

export type ThreeFallbackReason =
  | 'webgl'
  | 'reduced-motion'
  | 'low-end'
  | 'failed'
  | 'ready';

interface ThreeCapability {
  enabled: boolean;
  reason: ThreeFallbackReason;
}

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

let cachedWebGL2: boolean | null = null;

function canUseWebGL2(): boolean {
  if (cachedWebGL2 !== null) return cachedWebGL2;

  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');
    if (!context) {
      cachedWebGL2 = false;
      return false;
    }
    context.getExtension('WEBGL_lose_context')?.loseContext();
    cachedWebGL2 = true;
    return true;
  } catch {
    cachedWebGL2 = false;
    return false;
  }
}

function readDebugMode(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('three');
}

export function resolveThreeCapability(): ThreeCapability {
  if (typeof window === 'undefined') {
    return { enabled: false, reason: 'webgl' };
  }

  const debugMode = readDebugMode();

  if (debugMode === 'off') return { enabled: false, reason: 'webgl' };

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return { enabled: false, reason: 'reduced-motion' };
  }

  if (debugMode === 'low-end') return { enabled: false, reason: 'low-end' };
  if (debugMode === 'reduced') {
    return { enabled: false, reason: 'reduced-motion' };
  }
  if (debugMode === 'on') {
    return canUseWebGL2()
      ? { enabled: true, reason: 'ready' }
      : { enabled: false, reason: 'webgl' };
  }

  if (!canUseWebGL2()) return { enabled: false, reason: 'webgl' };

  const navigatorWithMemory = navigator as NavigatorWithMemory;
  const cores = navigator.hardwareConcurrency ?? 8;
  const memory = navigatorWithMemory.deviceMemory;

  if (cores <= 4 || (typeof memory === 'number' && memory <= 4)) {
    return { enabled: false, reason: 'low-end' };
  }

  return { enabled: true, reason: 'ready' };
}

export default function useThreeCapability() {
  const [capability, setCapability] = useState<ThreeCapability>({
    enabled: false,
    reason: 'webgl',
  });
  const [failed, setFailed] = useState(false);
  const markFailed = useCallback(() => setFailed(true), []);

  useEffect(() => {
    const update = () => setCapability(resolveThreeCapability());
    update();

    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => update();
    media.addEventListener?.('change', onChange);

    return () => media.removeEventListener?.('change', onChange);
  }, []);

  return {
    enabled: capability.enabled && !failed,
    reason: failed ? ('failed' as const) : capability.reason,
    markFailed,
  };
}

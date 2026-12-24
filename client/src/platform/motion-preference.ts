import { useMemo, useSyncExternalStore } from 'react';

/**
 * 全局动效偏好（三态，唯一事实源）
 *
 * `auto` 跟随系统 `prefers-reduced-motion`，`on` / `off` 是用户的显式选择。
 * **显式选择必须优先于系统偏好**：此前的实现是 `属性 === 'off' || mq.matches`，
 * 系统开启「减少动态效果」时该式恒为 true，页面上的开启按钮就成了摆设。
 *
 * 生效结果写在 `<html data-motion="on|off">` 上，CSS 只认这个属性——
 * 不要再保留 `@media (prefers-reduced-motion: reduce)` 块，否则「强制开启」
 * 会被媒体查询再压回去。
 */

export type MotionMode = 'auto' | 'on' | 'off';

const STORAGE_KEY = 'beidou-motion';
const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';
const MODE_ORDER: MotionMode[] = ['auto', 'on', 'off'];

let mode: MotionMode = 'auto';
let systemReduced = false;
let initialized = false;
const listeners = new Set<() => void>();

function isMotionMode(value: string | null): value is MotionMode {
  return value === 'auto' || value === 'on' || value === 'off';
}

function readStoredMode(): MotionMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isMotionMode(stored) ? stored : 'auto';
  } catch {
    return 'auto';
  }
}

function querySystemReduced(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCE_QUERY).matches;
}

export function isMotionDisabled(): boolean {
  if (mode === 'off') return true;
  if (mode === 'on') return false;
  return systemReduced;
}

function applyToDocument(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-motion', isMotionDisabled() ? 'off' : 'on');
}

function emit(): void {
  applyToDocument();
  listeners.forEach((listener) => listener());
}

function refreshFromSystem(): void {
  systemReduced = querySystemReduced();
  emit();
}

export function initMotionPreference(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  mode = readStoredMode();
  systemReduced = querySystemReduced();
  applyToDocument();

  const query = window.matchMedia(REDUCE_QUERY);
  // change 回调里读到的 matches 可能是切换前的旧值（实测 CDP 模拟下如此），
  // 延后一帧重新查询一次，再重算。
  const onSystemChange = (): void => {
    requestAnimationFrame(refreshFromSystem);
  };

  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onSystemChange);
  } else if (typeof query.addListener === 'function') {
    query.addListener(onSystemChange);
  }

  window.addEventListener('focus', onSystemChange);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) onSystemChange();
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    mode = readStoredMode();
    emit();
  });
}

export function getMotionMode(): MotionMode {
  return mode;
}

export function getSystemReduced(): boolean {
  return systemReduced;
}

export function setMotionMode(next: MotionMode): void {
  mode = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // 隐私模式下存储不可用，本次会话内仍然生效
  }
  emit();
}

export function cycleMotionMode(): MotionMode {
  const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
  setMotionMode(next);
  return next;
}

export function subscribeMotion(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMotionSnapshot(): string {
  return [
    mode,
    isMotionDisabled() ? 'off' : 'on',
    systemReduced ? 'reduced' : 'normal',
  ].join('|');
}

/** 订阅动效开关；`disabled` 为 true 时所有动效都应停在终态。 */
export interface MotionState {
  mode: MotionMode;
  disabled: boolean;
  systemReduced: boolean;
}

function parseSnapshot(snapshot: string): MotionState {
  const [mode, state, system] = snapshot.split('|');
  return {
    mode: mode === 'on' || mode === 'off' ? mode : 'auto',
    disabled: state === 'off',
    systemReduced: system === 'reduced',
  };
}

export const useMotionState = (): MotionState => {
  const snapshot = useSyncExternalStore(
    subscribeMotion,
    getMotionSnapshot,
    () => 'auto|off|normal',
  );
  return useMemo(() => parseSnapshot(snapshot), [snapshot]);
};

export const useMotionDisabled = (): boolean => useMotionState().disabled;

initMotionPreference();

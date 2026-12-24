import type { DshStateModule } from './types';

export const DSH_CANVAS: { width: number; height: number } = { width: 192, height: 208 };

const STATE_LOADERS: Record<string, () => Promise<{ default: DshStateModule }>> = {
  // 首帧精灵由 index.html 的 preload 预载（像素模式下才生效），这里保持按需加载，
  // 避免 6 帧 PNG 进入主模块依赖后被高清模式白拉
  'idle': () => import('./state-idle'),
  'jumping': () => import('./state-jumping'),
  'waving': () => import('./state-waving'),
  'speaking': () => import('./state-speaking'),
  'listening': () => import('./state-listening'),
  'noting': () => import('./state-noting'),
  'searching': () => import('./state-searching'),
  'typing': () => import('./state-typing'),
  'writing': () => import('./state-writing'),
  'reading': () => import('./state-reading'),
  'painting': () => import('./state-painting'),
  'mood-sad': () => import('./state-mood-sad'),
  'mood-surprised': () => import('./state-mood-surprised'),
  'mood-happy': () => import('./state-mood-happy'),
};

const STATE_ALIASES: Record<string, string> = {
  poke: 'jumping',
};

export const USED_DSH_STATES = [
  'idle',
  'jumping',
  'waving',
  'speaking',
  'listening',
  'noting',
  'searching',
  'typing',
  'writing',
  'reading',
  'painting',
  'mood-sad',
  'mood-surprised',
  'mood-happy',
] as const;

export type DshStateId = (typeof USED_DSH_STATES)[number];

const cache: Map<string, Promise<DshStateModule>> = new Map();

export const resolveDshState = (state: string): string =>
  STATE_ALIASES[state] ?? state;

export const loadDshState = (state: string): Promise<DshStateModule> => {
  const id: string = resolveDshState(state);
  const cached: Promise<DshStateModule> | undefined = cache.get(id);
  if (cached) {
    return cached;
  }
  const loader = STATE_LOADERS[id];
  if (!loader) {
    return Promise.reject(new Error(`Unknown pixel state: ${state}`));
  }
  const promise: Promise<DshStateModule> = loader().then(
    (mod: { default: DshStateModule }): DshStateModule => mod.default,
  );
  cache.set(id, promise);
  return promise;
};

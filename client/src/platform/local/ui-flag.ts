/**
 * 主站界面版本开关（v2 迁移期，v1.83.0 起）。
 *
 * 解析优先级（从高到低）：
 *   1. 地址栏 `?ui=v1|v2`（一次性覆盖，命中后写回 localStorage，便于分享“这一版”的链接）
 *   2. `localStorage['beidou-ui']`（用户上次的选择，设置页写入）
 *   3. 默认 `v2`
 *
 * 设计约束：
 * - 老界面不删、不藏死：`v1` 仍然渲染现有页面树，`/legacy/*` 是它的显式入口别名。
 * - 本文件只管“选哪一版”，不 import 任何页面或组件，避免把两棵树耦合进来
 *   （v2 外壳落地后由 `app.tsx` 按返回值分支）。
 * - 纯函数 + 可注入的 search/storage，便于在 Node 里做单测，不依赖浏览器全局。
 */

export type UiVersion = 'v1' | 'v2';

export const UI_VERSION_STORAGE_KEY = 'beidou-ui';
export const UI_VERSION_PARAM = 'ui';
export const LEGACY_PATH_PREFIX = '/legacy';

/** 迁移期内默认走新版；新版尚未落地的阶段，两版共用同一页面树（见 app.tsx 注释）。 */
export const DEFAULT_UI_VERSION: UiVersion = 'v2';

export const UI_VERSIONS: readonly UiVersion[] = ['v1', 'v2'];

export interface UiVersionStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function isUiVersion(value: unknown): value is UiVersion {
  return value === 'v1' || value === 'v2';
}

/** `?ui=v1` 之类的单值 → 版本；无法识别时返回 null（不猜、不降级成默认） */
export function parseUiVersion(value: string | null | undefined): UiVersion | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return isUiVersion(normalized) ? normalized : null;
}

export function readQueryUiVersion(search: string): UiVersion | null {
  if (!search) return null;
  const query = search.startsWith('?') ? search.slice(1) : search;
  for (const part of query.split('&')) {
    if (!part) continue;
    const [rawKey, rawValue = ''] = part.split('=');
    if (decodeURIComponent(rawKey) !== UI_VERSION_PARAM) continue;
    return parseUiVersion(decodeURIComponent(rawValue));
  }
  return null;
}

export function readStoredUiVersion(storage?: UiVersionStorage | null): UiVersion | null {
  const target = storage ?? safeStorage();
  if (!target) return null;
  try {
    return parseUiVersion(target.getItem(UI_VERSION_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function persistUiVersion(
  version: UiVersion,
  storage?: UiVersionStorage | null,
): void {
  const target = storage ?? safeStorage();
  if (!target) return;
  try {
    target.setItem(UI_VERSION_STORAGE_KEY, version);
  } catch {
    /* 隐私模式或配额满：开关只在本次会话生效，不阻断页面 */
  }
}

/**
 * 最终生效版本。`search` 缺省取当前地址；显式传入空串表示“没有查询参数”。
 */
export function resolveUiVersion(
  search?: string,
  storage?: UiVersionStorage | null,
): UiVersion {
  const effectiveSearch = search ?? (typeof window === 'undefined' ? '' : window.location.search);
  return (
    readQueryUiVersion(effectiveSearch) ??
    readStoredUiVersion(storage) ??
    DEFAULT_UI_VERSION
  );
}

/** 把版本写到 `<html data-ui="…">`，供样式与排障脚本判断当前渲染的是哪一版 */
export function applyUiVersionToDocument(version: UiVersion, root?: HTMLElement | null): void {
  const target = root ?? (typeof document === 'undefined' ? null : document.documentElement);
  if (!target) return;
  target.dataset.ui = version;
}

/** `/legacy/memories` → `{ legacy: true, path: '/memories/x' }`；普通路径原样返回。 */
export function stripLegacyPrefix(pathname: string): { legacy: boolean; path: string } {
  if (!pathname) return { legacy: false, path: '/' };
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (normalized === LEGACY_PATH_PREFIX) return { legacy: true, path: '/' };
  const prefix = `${LEGACY_PATH_PREFIX}/`;
  if (!normalized.startsWith(prefix)) return { legacy: false, path: normalized };
  const rest = normalized.slice(prefix.length);
  return { legacy: true, path: `/${rest}` };
}

/** 可分享的旧版链接：`/legacy/memories` */
export function legacyHref(pathname: string, search = '', hash = ''): string {
  const { path } = stripLegacyPrefix(pathname);
  const suffix = path === '/' ? '' : path;
  return `${LEGACY_PATH_PREFIX}${suffix}${search}${hash}`;
}

function safeStorage(): UiVersionStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

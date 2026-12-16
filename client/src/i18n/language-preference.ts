import { useMemo, useSyncExternalStore } from 'react';

export type LanguagePreference = 'auto' | 'zh-CN' | 'en';
export type AppLanguage = 'zh-CN' | 'en';

const STORAGE_KEY = 'beidou-lang';

let preference: LanguagePreference = 'auto';
let initialized = false;
const listeners = new Set<() => void>();

function isLanguagePreference(value: string | null): value is LanguagePreference {
  return value === 'auto' || value === 'zh-CN' || value === 'en';
}

function readStoredPreference(): LanguagePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isLanguagePreference(stored) ? stored : 'auto';
  } catch {
    return 'auto';
  }
}

export function detectBrowserLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'zh-CN';
  const langs: readonly string[] =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
  for (const lang of langs) {
    const lower = (lang ?? '').toLowerCase();
    if (lower.startsWith('zh')) return 'zh-CN';
    if (lower.startsWith('en')) return 'en';
  }
  return 'zh-CN';
}

export function resolveLanguage(pref: LanguagePreference): AppLanguage {
  return pref === 'auto' ? detectBrowserLanguage() : pref;
}

export function getResolvedLanguage(): AppLanguage {
  return resolveLanguage(preference);
}

function applyToDocument(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('lang', getResolvedLanguage());
}

function emit(): void {
  applyToDocument();
  listeners.forEach((listener) => listener());
}

export function initLanguagePreference(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  preference = readStoredPreference();
  applyToDocument();
  window.addEventListener('languagechange', () => {
    if (preference === 'auto') emit();
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    preference = readStoredPreference();
    emit();
  });
}

export function getLanguagePreference(): LanguagePreference {
  return preference;
}

export function setLanguagePreference(next: LanguagePreference): void {
  preference = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // 隐私模式下存储不可用，本次会话内仍然生效
  }
  emit();
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLanguageSnapshot(): string {
  return `${preference}|${getResolvedLanguage()}`;
}

export interface LanguageState {
  preference: LanguagePreference;
  resolved: AppLanguage;
}

function parseSnapshot(snapshot: string): LanguageState {
  const [pref, resolved] = snapshot.split('|');
  return {
    preference: isLanguagePreference(pref) ? pref : 'auto',
    resolved: resolved === 'en' ? 'en' : 'zh-CN',
  };
}

export const useLanguageState = (): LanguageState => {
  const snapshot = useSyncExternalStore(
    subscribeLanguage,
    getLanguageSnapshot,
    () => 'auto|zh-CN',
  );
  return useMemo(() => parseSnapshot(snapshot), [snapshot]);
};

initLanguagePreference();

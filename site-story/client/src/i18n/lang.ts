export const LANGS = ['zh', 'en'] as const;

export type Lang = (typeof LANGS)[number];

export type Localized<T> = Record<Lang, T>;

export const DEFAULT_LANG: Lang = 'zh';

export const LANG_STORAGE_KEY = 'beidou-memory-lang';

export const isLang = (value: string): value is Lang =>
  (LANGS as readonly string[]).includes(value);

export const readStoredLang = (): Lang => {
  try {
    const stored: string | null = window.localStorage.getItem(LANG_STORAGE_KEY);
    return stored !== null && isLang(stored) ? stored : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
};

export const storeLang = (lang: Lang): void => {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    return;
  }
};

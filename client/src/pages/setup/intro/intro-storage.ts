import {
  INTRO_SESSION_KEY,
  INTRO_STORAGE_KEY,
  shouldPlayIntro,
  stripIntroParam,
} from './intro-config';

let memorySeen = false;

const read = (storage: Storage, key: string): boolean => {
  try {
    return storage.getItem(key) !== null;
  } catch {
    return false;
  }
};

const write = (storage: Storage, key: string): boolean => {
  try {
    storage.setItem(key, '1');
    return true;
  } catch {
    return false;
  }
};

export const hasSeenIntro = (): boolean => {
  if (memorySeen) return true;
  if (typeof window === 'undefined') return false;
  try {
    if (read(window.localStorage, INTRO_STORAGE_KEY)) return true;
  } catch {
    // 隐私模式下读取 localStorage 本身可能抛错，继续看 session。
  }
  try {
    return read(window.sessionStorage, INTRO_SESSION_KEY);
  } catch {
    return false;
  }
};

export const markIntroSeen = (): void => {
  memorySeen = true;
  if (typeof window === 'undefined') return;
  try {
    if (write(window.localStorage, INTRO_STORAGE_KEY)) return;
  } catch {
    // 隐私模式：localStorage 不可写，退回 sessionStorage。
  }
  try {
    write(window.sessionStorage, INTRO_SESSION_KEY);
  } catch {
    // 两者都不可用时由 memorySeen 兜底，本次会话内仍不阻断进入。
  }
};

export const shouldPlayIntroInLocation = (search: string): boolean =>
  shouldPlayIntro(search, hasSeenIntro());

export const introTargetOf = (search: string): string =>
  `/setup${stripIntroParam(search)}`;

export const REPO_URL = 'https://github.com/tiger079/beidou-memory';

export const CHARACTER_ATTRIBUTION_ZH =
  '鲸鱼娘形象源自社区二创 —— 原作「溟月」@上善无形，DeepSeek 元素二创 @ZipZipPipe，CC BY-NC-SA 4.0。';

export const SECTION_IDS = {
  hero: 'hero',
  pains: 'pains',
  theater: 'theater',
  persona: 'persona',
  memory: 'memory',
  recall: 'recall',
  skills: 'skills',
  ledger: 'ledger',
  isolation: 'isolation',
  selfhost: 'selfhost',
  start: 'start',
  cta: 'cta',
} as const;

export type SectionId = (typeof SECTION_IDS)[keyof typeof SECTION_IDS];

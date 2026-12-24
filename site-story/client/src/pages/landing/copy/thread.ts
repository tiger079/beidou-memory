import type { Localized } from '@client/src/i18n/lang';

export interface ThreadCopy {
  label: string;
  nodes: string[];
  ariaLabel: string;
}

export const threadCopy: Localized<ThreadCopy> = {
  zh: {
    label: '记忆线',
    nodes: ['事实', '经验', '观察', '实体', '关系'],
    ariaLabel: '记忆线：事实、经验、观察、实体、关系，五层记忆顺着这条线慢慢长出来',
  },
  en: {
    label: 'Memory line',
    nodes: ['Facts', 'Experiences', 'Observations', 'Entities', 'Relations'],
    ariaLabel: 'Memory line: facts, experiences, observations, entities and relations — five memory layers growing along the line',
  },
};

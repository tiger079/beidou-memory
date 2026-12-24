import type { Localized } from '@client/src/i18n/lang';

export interface CtaCopy {
  title: string;
  lead: string;
  cta: string;
  repo: string;
  mascotLabel: string;
}

export const ctaCopy: Localized<CtaCopy> = {
  zh: {
    title: '下一次见面，让它一眼认出你',
    lead: '记忆没丢，它还是它。从今天起，给那个陪你聊天的家伙一份会生长的长期记忆。',
    cta: '开始养你的智能体',
    repo: '去 GitHub 看看',
    mascotLabel: '鲸鱼娘闭眼轻笑，蓝渐变长发垂在肩头，大鲸尾轻轻摆动',
  },
  en: {
    title: 'Next time, let it know you at a glance',
    lead: 'The memories stay. It is still your agent. Starting today, give the one who chats with you a memory that grows.',
    cta: 'Start raising your agent',
    repo: 'View on GitHub',
    mascotLabel: 'Whale Girl smiling with her eyes closed, long blue-gradient hair, big whale tail swaying',
  },
};

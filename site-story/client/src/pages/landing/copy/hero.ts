import type { Localized } from '@client/src/i18n/lang';

export interface HeroCopy {
  eyebrow: string;
  claim: string;
  promise: string;
  lead: string;
  cta: string;
  secondary: string;
  mascotLabel: string;
  notes: string[];
  badges: string[];
}

export const heroCopy: Localized<HeroCopy> = {
  zh: {
    eyebrow: '智能体长期记忆',
    claim: '你的智能体不该每次都从零认识你。',
    promise: '给它一份会生长的长期记忆。',
    lead: '记忆就是它之所以是它。上下文被清空、窗口重开、模型换掉，对它来说就等于被换了一个——把记忆留住，它还是它。你设的人设、聊过的日常、一起攒下的梗，鲸鱼娘都替你温着，像一碗一直热着的米饭。',
    cta: '开始养你的智能体',
    secondary: '看看小剧场',
    mascotLabel: '鲸鱼娘自然微笑，张开双手站在浅海蓝卡片上，蓝渐变长发垂到腰间，女仆装围裙上绣着小鲸鱼，身后大鲸尾轻轻摆动',
    notes: ['不吃香菜', '周一最忙', '别叫我胖'],
    badges: ['开源', '一条命令自部署', 'MCP + REST'],
  },
  en: {
    eyebrow: 'Long-term memory for your agent',
    claim: 'Your agent shouldn’t have to meet you all over again every time.',
    promise: 'Give it a memory that grows.',
    lead: 'Memory is what makes it itself. Clear the context, reopen the window, swap the model — and to you, it is someone else entirely. Keep the memory, and it is still it. The persona you set, the day-to-day chats, the inside jokes you built together — Whale Girl keeps them all warm, like a bowl of rice that never goes cold.',
    cta: 'Start raising your agent',
    secondary: 'Watch the little story',
    mascotLabel: 'Whale Girl smiling with her arms open on a soft sea-blue card — long blue-gradient hair, maid outfit with a little whale on the apron, big whale tail behind her',
    notes: ['No cilantro', 'Busiest on Mondays', "Don't call me fat"],
    badges: ['Open source', 'Self-host in one command', 'MCP + REST'],
  },
};

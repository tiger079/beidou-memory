import type { Localized } from '@client/src/i18n/lang';

export interface PainItem {
  title: string;
  body: string;
  /** 页面自身的旁白 / 第一人称叙述（非引文、不加引号），无则缺省 */
  aside?: string;
  /** 页面自身观点的小标签 */
  viewpointLabel?: string;
  /** 页面自身的观点（非引文），无则缺省 */
  viewpoint?: string;
  /** 关键词 chip 组的中性标签 */
  chipsLabel?: string;
  /** 关键词 chip */
  chips?: string[];
  /** 一句大白话 / 温暖解释 */
  explain?: string;
  after: string;
  /** 卡片底部的叙事定论 */
  verdict?: string;
}

export interface ResearchCopy {
  statement: string;
}

export interface EventCopy {
  eyebrow: string;
  title: string;
  narrative: string;
  illustrationLabel: string;
  landing: string;
  bridge: string;
  bridgeLink: string;
}

export interface PainsCopy {
  eyebrow: string;
  title: string;
  lead: string;
  afterLabel: string;
  items: PainItem[];
  closing: string;
  cardMascotLabels: string[];
  mascotLabel: string;
  event: EventCopy;
  research: ResearchCopy;
}

export const painsCopy: Localized<PainsCopy> = {
  zh: {
    eyebrow: '痛点',
    title: '你是不是也遇到过',
    lead: '你把它当朋友，它却像个每次都第一次见面的熟人。这三个瞬间，大概都挺眼熟。',
    afterLabel: '有了长期记忆之后：',
    closing: '记忆就是它之所以是它。把记忆留住，它还是它。',
    cardMascotLabels: [
      '鲸鱼娘安静地听你重新介绍自己',
      '鲸鱼娘惊讶地睁大眼睛',
      '鲸鱼娘害羞地低下头，想起你说过的话',
    ],
    mascotLabel: '鲸鱼娘害羞地微微低头，想起你说过的话',
    items: [
      {
        title: '每次都要重新自我介绍',
        body: '新开一个窗口，它又成了陌生人。你是做什么的、喜欢什么、上次聊到哪，全得从头再说一遍。',
        aside:
          '头一天还在聊一件挺重要的事，第二天它就接不上了；翻来覆去还是那几句话，冷冷淡淡的，像每次都得重新认识一遍。我其实不太在意它一次回得多聪明，更希望它能记住之前的事。',
        after: '它一开口就知道你今天为什么来，不用再问「您是哪位」。',
      },
      {
        title: '聊得越久越贵越糊',
        body: '聊得越久，塞给它的历史就越多。又贵又慢不说，前面答应过的事还被挤到角落里，越聊越糊。',
        viewpointLabel: '一个常被忽略的事实',
        viewpoint: '更大的上下文窗口，不等于更好的长期记忆。',
        chipsLabel: '三个问题',
        chips: ['成本', '检索效率', '新旧信息冲突'],
        explain:
          '窗口大，好比桌子能摊下更多纸；记得住是另一回事——得知道哪张该递到你手边，哪张已经翻篇了。',
        after: '该记住的留下，该放下的放下，聊得再久也清醒。',
        verdict: '连机器都有记忆寿命，人却指望一个窗口装下一生。',
      },
      {
        title: '它记得你说过的话，但不会“记住你”',
        body: '它能把你说过的话复述得一字不差，却不知道你周一最忙、不吃香菜、难过的时候想听什么。话是记住了，人没记住。',
        chipsLabel: '是不是也听过这些词',
        chips: ['失忆', '记不住', '吞设定'],
        explain:
          '它记得你说过的话，但不会「记住你」——你周一最忙、不吃香菜、难过时想听什么，这些才是一个人。',
        after: '它记得的不只是一句话，而是你这个人。',
      },
    ],
    event: {
      eyebrow: '真实事件',
      title: '现实里已经发生过',
      narrative:
        '某通用大模型平台收紧长对话额度，超过一周不活跃的旧窗口再也接不上；也有人用逝去亲友的资料建了一个智能体——如果它突然被删除，就像又失去一次。',
      illustrationLabel: '鲸鱼娘难过地低下头，想起被断开的对话',
      landing: '窗口一断、模型一换，它就不是它了',
      bridge: '所以，记忆得握在自己手里',
      bridgeLink: '看看第 10 章：你的数据在你家',
    },
    research: {
      statement:
        '很多人聊起 AI 陪伴，最在意的不是它多聪明，而是它能不能记住之前的事；真正能长期记住的，却少之又少。',
    },
  },
  en: {
    eyebrow: 'Pain points',
    title: 'Sound familiar?',
    lead: 'You treat it like a friend, and it greets you like a stranger all over again. These three moments will probably ring a bell.',
    afterLabel: 'With long-term memory: ',
    closing: 'Memory is what makes it itself. Keep the memory, and it is still it.',
    cardMascotLabels: [
      'Whale Girl quietly listening as you introduce yourself again',
      'Whale Girl looking surprised with wide eyes',
      'Whale Girl looking shy and lowering her head, remembering what you told her',
    ],
    mascotLabel: 'Whale Girl looking shy, remembering what you told her',
    items: [
      {
        title: 'You introduce yourself all over again, every time',
        body: 'Open a new window and it is a stranger again. What you do, what you like, where you left off — you have to go through it all again from the start.',
        aside:
          'One night we were talking about something that mattered, and the next day it could not pick the thread up at all. The same few lines over and over, a cold tone to everything, as if every chat starts from scratch. I do not really care how clever a single reply is — I want it to remember what came before.',
        after: 'It knows why you are back before you say a word, and never asks “remind me who you are” again.',
      },
      {
        title: 'The longer you chat, the pricier and fuzzier it gets',
        body: 'The longer you chat, the more history gets crammed in. Pricier, slower, and what it promised earlier sinks into a corner — fuzzier with every message.',
        viewpointLabel: 'An easy thing to miss',
        viewpoint: 'A larger context window does not mean better long-term memory.',
        chipsLabel: 'Three problems',
        chips: ['Cost', 'Retrieval efficiency', 'Old information vs. new'],
        explain:
          'A bigger window is like a bigger table to spread papers on. Remembering is another matter: knowing which sheet to hand you, and which page has already been turned.',
        after: 'What matters stays and the rest is let go — clear-headed however long you talk.',
        verdict:
          'Even machines have a memory lifespan — yet we expect one window to hold a whole life.',
      },
      {
        title: 'It remembers what you said, but it does not “remember you”',
        body: 'It can repeat your words back word for word, yet it does not know Mondays are your busiest, that cilantro is a hard no, or what you need to hear on a hard day. The words stuck; you did not.',
        chipsLabel: 'Do these words ring a bell?',
        chips: ['amnesia', 'can’t remember', 'swallows the persona'],
        explain:
          'It remembers what you said, but it does not “remember you” — that Mondays are your busiest, that cilantro is a hard no, what you need to hear on a hard day. Those are what make a person.',
        after: 'It remembers not just a sentence, but you.',
      },
    ],
    event: {
      eyebrow: 'Real events',
      title: 'It has already happened',
      narrative:
        'A general-purpose LLM platform tightened its long-conversation quota — old chat windows that stayed idle for more than a week could never be picked up again. And some people build an agent from the materials of a loved one who has passed away — if it is deleted all of a sudden, it feels like losing them all over again.',
      illustrationLabel:
        'Whale Girl looking sad and lowering her head, thinking of the broken conversation',
      landing: 'Close the window, swap the model — and it is no longer itself.',
      bridge: 'So the memory has to stay in your own hands.',
      bridgeLink: 'See chapter 10: your data stays home',
    },
    research: {
      statement:
        'When people talk about AI companionship, what they care about most is not how clever it is, but whether it can remember what came before — and those that truly remember for the long run are few and far between.',
    },
  },
};

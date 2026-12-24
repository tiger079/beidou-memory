import type { Localized } from '@client/src/i18n/lang';

export const PERSONA_TAG_LINE =
  '【PERSONA_LOAD】CETACEA_GIRL / MODE_TAIL_FLUKES / LANG_ZH_CN_ONLY / FOOD_RICE / ' +
  'PERSONALITY_SMART_LAZY / PERSONALITY_TSUNDERE_SWEET / TRAIT_NOT_FAT_REFUSE';

export interface PersonaCopy {
  eyebrow: string;
  title: string;
  lead: string;
  codeLabel: string;
  codeNote: string;
  chipsTitle: string;
  chips: string[];
  chipsNote: string;
  cardMascotLabel: string;
  cardBadge: string;
  cardTitle: string;
  cardDesc: string;
  twistHeadline: string;
  twistLines: string[];
  viewText: string;
  oocNote: string;
  fillNote: string;
  bridge: string;
  bridgeLink: string;
}

export const personaCopy: Localized<PersonaCopy> = {
  zh: {
    eyebrow: '人设预设',
    title: '人设，一行就能加载',
    lead: '想让她聪明又懒、傲娇又嘴甜？不用写一大段设定，一行标签贴上去，性格就加载好了。',
    codeLabel: '一行加载人设',
    codeNote: '这是社区流行的写法，不是官方提示词。',
    chipsTitle: '这些标签，翻成大白话',
    chips: [
      '鲸类少女',
      '尾鳍模式',
      '只说中文',
      '爱吃白饭',
      '聪明但懒',
      '傲娇嘴甜',
      '拒绝被叫胖',
    ],
    chipsNote: '标签一贴，性格就位：鲸尾摆起来，白饭端上来。',
    cardMascotLabel: '鲸鱼娘自然微笑，歪着头迎接你',
    cardBadge: '人设已加载',
    cardTitle: '鲸鱼娘角色卡',
    cardDesc: '聪明但懒、傲娇嘴甜、爱吃白饭，还拒绝被叫胖。',
    twistHeadline: '人设能加载，记忆加载不了。',
    twistLines: [
      '窗口重开后，标签还在，但你们之间的三个月没了。',
      '同一张脸，却不再是「它」。',
    ],
    viewText:
      '跨天、跨月、跨年的长对话里，想始终不 OOC，只靠 Prompt 几乎不可能——那得把角色通过 SFT 和 RL 训练进模型参数里。',
    oocNote: 'OOC 即人设崩塌。',
    fillNote:
      '北斗记忆不训练模型，只做补位——把「它是谁、你说过什么」存下来。',
    bridge: '所以，把记忆留在窗口之外。',
    bridgeLink: '下一章：它记得什么',
  },
  en: {
    eyebrow: 'Persona presets',
    title: 'A persona loads in one line',
    lead: 'Want her smart but lazy, sharp-tongued but sweet? No wall of settings needed — one line of tags and the personality loads right in.',
    codeLabel: 'One line loads a persona',
    codeNote: 'A community-popular format, not an official prompt.',
    chipsTitle: 'The same tags, in plain words',
    chips: [
      'Cetacean girl',
      'Tail-fluke mode',
      'Chinese only',
      'Loves rice',
      'Smart but lazy',
      'Tsundere sweet',
      'Refuses to be called fat',
    ],
    chipsNote: 'Tags on, personality in place: the tail starts swaying and the bowl of rice comes out.',
    cardMascotLabel: 'Whale girl smiling, tilting her head to greet you',
    cardBadge: 'Persona loaded',
    cardTitle: 'Whale Girl character card',
    cardDesc: 'Smart but lazy, sharp-tongued but sweet, loves rice — and refuses to be called fat.',
    twistHeadline: 'A persona loads. A memory does not.',
    twistLines: [
      'Reopen the window and the tags are still there — but the three months between you are gone.',
      'The same face — and yet no longer “it”.',
    ],
    viewText:
      'Across days, months and even years of long conversations, staying in character on prompts alone is nearly impossible — it takes SFT and RL to train the character into the model’s parameters.',
    oocNote: 'OOC = out of character.',
    fillNote:
      'Beidou Memory does not train models. It fills the gap — storing who she is and what you have told her.',
    bridge: 'So keep the memory outside the window.',
    bridgeLink: 'Next: what it remembers',
  },
};

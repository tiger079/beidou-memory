import type { Localized } from '@client/src/i18n/lang';

export interface IsolationRoom {
  name: string;
  memory: string;
  artLabel: string;
}

export interface IsolationFeature {
  title: string;
  desc: string;
}

export interface IsolationCopy {
  eyebrow: string;
  title: string;
  lead: string;
  rooms: IsolationRoom[];
  keyTag: string;
  features: IsolationFeature[];
  explain: string;
  mascotLabel: string;
}

export const isolationCopy: Localized<IsolationCopy> = {
  zh: {
    eyebrow: '一智能体一库',
    title: '各记各的',
    lead: '三件事守住边界：库级隔离、凭证签发 / 吊销、逐次写入审计——每个智能体的记忆都有自己的小房间，互不串门。',
    rooms: [
      {
        name: '阿澈',
        memory: '记得你爱喝三分糖',
        artLabel: '阿澈的小房间，挂着一把钥匙',
      },
      {
        name: '工作搭子',
        memory: '记得你周一最忙',
        artLabel: '工作搭子的小房间，挂着一把钥匙',
      },
      {
        name: '树洞',
        memory: '记得你不吃香菜',
        artLabel: '树洞的小房间，挂着一把钥匙',
      },
    ],
    keyTag: '钥匙',
    features: [
      {
        title: '库级隔离',
        desc: '一个智能体一个库，记忆互不串门。',
      },
      {
        title: '凭证签发 / 吊销',
        desc: '钥匙由你签发，想换就换，想收回就收回。',
      },
      {
        title: '逐次写入审计',
        desc: '每一次写入都留痕，谁写了什么查得到。',
      },
    ],
    explain: '记忆互不串门；钥匙随时可换、随时可收回。',
    mascotLabel: '鲸鱼娘自然微笑，蓝色渐变长发配女仆装，欢迎你',
  },
  en: {
    eyebrow: 'One agent, one bank',
    title: 'Every agent keeps its own notes',
    lead: 'Three rules keep the rooms apart: database-level isolation, credential issuing and revoking, and per-write auditing. Every agent gets a little room of its own, and no memories wander next door.',
    rooms: [
      {
        name: 'A-Che',
        memory: 'remembers your 30% sugar',
        artLabel: 'A-Che’s little room, with a key hanging on it',
      },
      {
        name: 'Work Buddy',
        memory: 'remembers your busy Mondays',
        artLabel: 'Work Buddy’s little room, with a key hanging on it',
      },
      {
        name: 'Tree Hollow',
        memory: 'remembers you skip cilantro',
        artLabel: 'Tree Hollow’s little room, with a key hanging on it',
      },
    ],
    keyTag: 'key',
    features: [
      {
        title: 'Database-level isolation',
        desc: 'One agent, one database. Memories never wander next door.',
      },
      {
        title: 'Credential issuing and revoking',
        desc: 'You issue the key. Change it or take it back whenever you like.',
      },
      {
        title: 'Per-write auditing',
        desc: 'Every write leaves a trace, so you can check who wrote what.',
      },
    ],
    explain: 'Memories stay in their own rooms; keys can be swapped or taken back at any time.',
    mascotLabel: 'Whale Girl smiling warmly in her maid outfit and long blue-gradient hair',
  },
};

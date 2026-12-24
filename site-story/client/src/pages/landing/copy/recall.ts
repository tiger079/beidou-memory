import type { Localized } from '@client/src/i18n/lang';

export type RecallLaneId =
  | 'keyword'
  | 'entity-graph'
  | 'timeline'
  | 'vector'
  | 'full-text'
  | 'spreading';

export interface RecallLaneCopy {
  id: RecallLaneId;
  name: string;
  metaphor: string;
  finds: string;
  badge?: string;
}

export interface RecallSectionCopy {
  eyebrow: string;
  title: string;
  lead: string;
  findsLabel: string;
  fusionTitle: string;
  fusionBadge: string;
  rerankChip: string;
  fusionDesc: string;
  fusionDiagramLabel: string;
  mascotCaption: string;
  mascotLabel: string;
  lanes: RecallLaneCopy[];
}

export const recallCopy: Localized<RecallSectionCopy> = {
  zh: {
    eyebrow: '六路召回',
    title: '它怎么想起来',
    lead: '六个小帮手同时翻记忆，再用 RRF(k=60) 把结果融合成一段刚刚好的回忆。',
    findsLabel: '它找的是：',
    fusionTitle: '六条小流，汇进一只碗',
    fusionBadge: 'RRF(k=60) 融合',
    rerankChip: '可选大模型重排',
    fusionDesc:
      '每条小流先排出自己的名次，RRF(k=60) 再把名次揉成一份名单：排得靠前、又出现在好几条小流里的，先端到你面前。想更准一点，还可以打开「可选大模型重排」。',
    fusionDiagramLabel: '六条小流从上方汇进一只碗，代表六路召回结果汇入 RRF(k=60) 融合',
    mascotCaption: '它正在想：这件事，该去哪一层翻？',
    mascotLabel: '鲸鱼娘平静地托着下巴思考，大鲸尾轻轻晃着',
    lanes: [
      {
        id: 'keyword',
        name: '关键词',
        metaphor: '像翻书后的索引：你提到「香菜」，它直接翻到写着「香菜」的那几页。',
        finds: '你原话说过的词',
      },
      {
        id: 'entity-graph',
        name: '实体图谱',
        metaphor:
          '像顺着人物关系找共同好友：从「汤圆」出发，摸到「你的猫」，再摸到「喂猫的你」。',
        finds: '人、宠物、地方之间的连线',
      },
      {
        id: 'timeline',
        name: '时序',
        metaphor: '像翻日历：按前后顺序找，上周说的、三个月前聊的，排得明明白白。',
        finds: '事情发生的先后',
      },
      {
        id: 'vector',
        name: '向量',
        metaphor:
          '像凭感觉找意思相近的那一页：你说「心里堵得慌」，它也能翻到写着「难过」的那几页。',
        finds: '意思相近、说法不同的记忆',
      },
      {
        id: 'full-text',
        name: '全文',
        metaphor: '像一页一页扫原话：不靠关键词也不靠猜，原句里有什么就找什么。',
        finds: '原话里的细节',
      },
      {
        id: 'spreading',
        name: '记忆链接扩散',
        metaphor:
          '像顺着一张便签，牵出旁边贴着的几张：你提到面馆，它顺手想起你常点的加辣。',
        finds: '顺着一条记忆牵出来的周边记忆',
        badge: '500ms 硬超时，降级为空命中',
      },
    ],
  },
  en: {
    eyebrow: 'Six recall lanes',
    title: 'How it recalls',
    lead: 'Six helpers search the memories at once, then RRF(k=60) blends the results into just the right memory.',
    findsLabel: 'It looks for: ',
    fusionTitle: 'Six little streams, one bowl',
    fusionBadge: 'RRF(k=60) fusion',
    rerankChip: 'Optional LLM rerank',
    fusionDesc:
      'Each stream ranks its own finds first, then RRF(k=60) blends those rankings into one list: things that rank high and show up in several streams are served to you first. Want it sharper? Turn on the optional LLM rerank.',
    fusionDiagramLabel:
      'Six streams flowing from above into one bowl, showing six recall lanes merging in RRF(k=60) fusion',
    mascotCaption: 'It is thinking: which layer should I check for this one?',
    mascotLabel: 'Whale Girl thinking quietly with a calm look, whale tail swaying gently',
    lanes: [
      {
        id: 'keyword',
        name: 'Keyword',
        metaphor:
          'Like the index at the back of a book: say “cilantro” and it flips straight to the pages marked “cilantro”.',
        finds: 'the exact words you used',
      },
      {
        id: 'entity-graph',
        name: 'Entity graph',
        metaphor:
          'Like following friendships to find a mutual friend: start from “Tangyuan”, reach “your cat”, then “the you who feeds the cat”.',
        finds: 'links between people, pets and places',
      },
      {
        id: 'timeline',
        name: 'Timeline',
        metaphor:
          'Like flipping through a calendar: it searches by order — what you said last week, what you mentioned three months ago.',
        finds: 'the order things happened in',
      },
      {
        id: 'vector',
        name: 'Vector',
        metaphor:
          'Like hunting for the page that feels similar: say “my chest feels tight” and it still finds the pages about “feeling down”.',
        finds: 'memories that mean the same, worded differently',
      },
      {
        id: 'full-text',
        name: 'Full-text',
        metaphor:
          'Like scanning the original lines page by page: no keywords, no guessing — whatever is in the sentence gets found.',
        finds: 'details in your own words',
      },
      {
        id: 'spreading',
        name: 'Memory-link spreading',
        metaphor:
          'Like tugging one sticky note and pulling the notes stuck beside it: mention the noodle shop and it remembers your usual extra-spicy order.',
        finds: 'nearby memories pulled in by one link',
        badge: '500ms hard timeout, degrades to empty hits',
      },
    ],
  },
};

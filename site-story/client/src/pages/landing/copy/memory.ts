import type { Localized } from '@client/src/i18n/lang';

export type MemoryLayerId =
  | 'facts'
  | 'experiences'
  | 'observations'
  | 'entities'
  | 'relations';

export interface MemoryLayerCopy {
  id: MemoryLayerId;
  name: string;
  plain: string;
  example: string;
}

export interface MemorySectionCopy {
  eyebrow: string;
  title: string;
  lead: string;
  exampleLabel: string;
  mascotCaption: string;
  mascotLabel: string;
  layers: MemoryLayerCopy[];
}

export const memoryCopy: Localized<MemorySectionCopy> = {
  zh: {
    eyebrow: '五层记忆',
    title: '它记得什么',
    lead: '事实、经验、观察、实体、关系——五层记忆，把关于你的点点滴滴分层收好。',
    exampleLabel: '比如',
    mascotCaption:
      '这五层，鲸鱼娘都替你温着。想起哪一层，就翻哪一层——翻开的，都是关于你的事。',
    mascotLabel: '鲸鱼娘平静地托着下巴，蓝渐变长发垂在肩头，认真思考的样子',
    layers: [
      {
        id: 'facts',
        name: '事实',
        plain: '你亲口说过的、不会变的小事，就原样放在这一层。',
        example: '「你不吃香菜」',
      },
      {
        id: 'experiences',
        name: '经验',
        plain: '一起经历过的事，会攒成「下次怎么待你更好」的经验。',
        example: '「上次你难过时，先听你说完，比急着给建议管用」',
      },
      {
        id: 'observations',
        name: '观察',
        plain: '不用你特意交代，它自己留意到的小规律。',
        example: '「你周一的消息总是最短——大概在忙」',
      },
      {
        id: 'entities',
        name: '实体',
        plain: '你生活里出现过的人、宠物、地方，一个个认清楚、记下来。',
        example: '「阿澈」「你的猫汤圆」「公司楼下那家面馆」',
      },
      {
        id: 'relations',
        name: '关系',
        plain: '把前面这些连起来，谁和谁是什么关系，一看就明白。',
        example: '「汤圆是你的猫；面馆开在你公司楼下」',
      },
    ],
  },
  en: {
    eyebrow: 'Five memory layers',
    title: 'What it remembers',
    lead: 'Facts, experiences, observations, entities, relations — five layers that keep every little thing about you in its place.',
    exampleLabel: 'For example',
    mascotCaption:
      'Whale Girl keeps all five layers warm for you. Ask for any layer and it flips right to it — everything inside is about you.',
    mascotLabel: 'Whale Girl thinking calmly, long blue-gradient hair over her shoulders',
    layers: [
      {
        id: 'facts',
        name: 'Facts',
        plain: 'Small, steady things you told it yourself, kept exactly as you said them.',
        example: '“You don’t eat cilantro.”',
      },
      {
        id: 'experiences',
        name: 'Experiences',
        plain: 'Things you have been through together, saved as “how to treat you better next time”.',
        example: '“Last time you were upset, listening to the end worked better than rushing to give advice.”',
      },
      {
        id: 'observations',
        name: 'Observations',
        plain: 'Little patterns it notices on its own, without you having to point them out.',
        example: '“Your Monday messages are always the shortest — you are probably busy.”',
      },
      {
        id: 'entities',
        name: 'Entities',
        plain: 'The people, pets and places in your life, each one known and kept by name.',
        example: '“A-Che”, “your cat Tangyuan”, “the noodle shop downstairs from your office”',
      },
      {
        id: 'relations',
        name: 'Relations',
        plain: 'It ties the layers together, so who is what to whom is clear at a glance.',
        example: '“Tangyuan is your cat; the noodle shop is downstairs from your office.”',
      },
    ],
  },
};

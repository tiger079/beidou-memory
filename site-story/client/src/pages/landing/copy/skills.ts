import type { Localized } from '@client/src/i18n/lang';

export interface SkillEtaTick {
  value: string;
  label: string;
}

export interface SkillCopy {
  eyebrow: string;
  title: string;
  lead: string;
  cardTitle: string;
  cardSubtitle: string;
  cardSecond: string;
  cardEtaLabel: string;
  cardEtaValue: string;
  etaScaleLabel: string;
  etaTicks: {
    fail: SkillEtaTick;
    start: SkillEtaTick;
    pass: SkillEtaTick;
  };
  flowTitle: string;
  flowOrder: string;
  flowTrial: string;
  flowRetire: string;
  flowNote: string;
  explainTitle: string;
  explain: string;
  mascotLabel: string;
  evidenceTitle: string;
  evidenceConclusion: string;
}

export const skillsCopy: Localized<SkillCopy> = {
  zh: {
    eyebrow: '技能卡',
    title: '越用越准',
    lead: '每张技能卡都带一个可靠性分 η，0.5 起、0.75 过、0.25 败。好用的留下，不好用的退役，越用越懂你。',
    cardTitle: '怎么哄你开心',
    cardSubtitle: '平时常翻的一张',
    cardSecond: '周一别打扰',
    cardEtaLabel: '可靠性分',
    cardEtaValue: '0.5',
    etaScaleLabel:
      '可靠性分 η 刻度：0.25 败、0.5 起、0.75 过，起点指针停在 0.5',
    etaTicks: {
      fail: { value: '0.25', label: '败' },
      start: { value: '0.5', label: '起' },
      pass: { value: '0.75', label: '过' },
    },
    flowTitle: '一张技能卡怎么留下',
    flowOrder: '试验上报 → 三态退役',
    flowTrial: '试验上报',
    flowRetire: '三态退役',
    flowNote:
      '靠「三态退役 + 试验上报」两件事兜底：好用的留下，不好用的退役。',
    explainTitle: '说人话',
    explain: '好用就留下，不好用就退役。用得越多，它越懂你的口味。',
    mascotLabel: '鲸鱼娘平静地想着这张技能卡靠不靠谱',
    evidenceTitle: '为什么要把旧卡退役',
    evidenceConclusion:
      '记忆不只要「记得准」，还要「用得对」——该更新的要更新，该退役的要退役。技能卡的三态退役，做的就是这件事。',
  },
  en: {
    eyebrow: 'Skill cards',
    title: 'Sharper with every use',
    lead: 'Every skill card carries a reliability score η — starts at 0.5, passes at 0.75, fails at 0.25. The good ones stay, the rest retire, and it knows you better with every use.',
    cardTitle: 'How to cheer you up',
    cardSubtitle: 'The one you reach for often',
    cardSecond: 'Do not disturb on Mondays',
    cardEtaLabel: 'Reliability score',
    cardEtaValue: '0.5',
    etaScaleLabel:
      'Reliability score η scale: fails at 0.25, starts at 0.5, passes at 0.75; the pointer sits at 0.5',
    etaTicks: {
      fail: { value: '0.25', label: 'fail' },
      start: { value: '0.5', label: 'start' },
      pass: { value: '0.75', label: 'pass' },
    },
    flowTitle: 'How a card earns its place',
    flowOrder: 'trial reporting → three-state retirement',
    flowTrial: 'Trial reporting',
    flowRetire: 'Three-state retirement',
    flowNote:
      'Two rules keep cards honest: three-state retirement + trial reporting. The good ones stay; the rest retire.',
    explainTitle: 'In plain words',
    explain:
      'Keep what works, retire what does not. The more you use it, the better it knows your taste.',
    mascotLabel: 'Whale Girl with a calm look, thinking about whether this skill card is reliable',
    evidenceTitle: 'Why old cards should retire',
    evidenceConclusion:
      'Memory needs to be not just accurate but used well — outdated entries should be updated, and what no longer holds should be retired. That is exactly what three-state retirement does for skill cards.',
  },
};

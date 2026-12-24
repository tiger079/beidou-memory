import type { Localized } from '@client/src/i18n/lang';

export interface LedgerStep {
  number: string;
  title: string;
  desc: string;
}

export interface LedgerCopy {
  eyebrow: string;
  title: string;
  lead: string;
  steps: LedgerStep[];
  traceLabel: string;
  traceChips: string[];
  ledgerLabel: string;
  lastWeekLabel: string;
  lastWeekText: string;
  thisWeekLabel: string;
  thisWeekText: string;
  verdictChip: string;
  appendLabel: string;
  appendText: string;
  keptNote: string;
  exampleTitle: string;
  example: string;
  mascotLabel: string;
  evidenceTitle: string;
  evidenceConclusion: string;
}

export const ledgerCopy: Localized<LedgerCopy> = {
  zh: {
    eyebrow: '信念账本',
    title: '不会偷偷改',
    lead: '新说的话和旧记录撞上了怎么办？它不会偷偷把旧的那行擦掉。矛盾自检 → 人工裁决 → 只记账不改原行，两个版本都留着，前像、哈希与时间戳可追溯。',
    steps: [
      {
        number: '1',
        title: '矛盾自检',
        desc: '新说的话跟旧记录撞上了？它先自己发现，标出来给你看。',
      },
      {
        number: '2',
        title: '人工裁决',
        desc: '到底听哪句，你来拍板，它不替你决定。',
      },
      {
        number: '3',
        title: '只记账不改原行',
        desc: '旧的那行原封不动，新账追加在旁边，两个版本都留着。',
      },
    ],
    traceLabel: '前像、哈希与时间戳可追溯',
    traceChips: ['前像', '哈希', '时间戳'],
    ledgerLabel:
      '账本示意：上周说喜欢、这周说腻了，两行都保持原样没被划掉，旁边挂着人工裁决标签和追加的一笔账',
    lastWeekLabel: '上周',
    lastWeekText: '喜欢',
    thisWeekLabel: '这周',
    thisWeekText: '腻了',
    verdictChip: '人工裁决',
    appendLabel: '追加账目 · 等你拍板',
    appendText: '这周想换点别的',
    keptNote: '两行都留着，一行都没划掉。',
    exampleTitle: '上周说喜欢，这周说腻了',
    example:
      '在北斗记忆里，这类新旧冲突这样判：矛盾自检 → 人工裁决 → 只记账不改原行。两个版本都留在账上，旧的那行一个字都不动。',
    mascotLabel: '鲸鱼娘平静地核对账本上的两行记录',
    evidenceTitle: '为什么「只记账不改原行」',
    evidenceConclusion:
      '记忆不只要「记得准」，还要「用得对」——旧信息该更新就更新、该退役就退役。所以新说法进来时，只记账、不改原行，两个版本都留得住。',
  },
  en: {
    eyebrow: 'Belief ledger',
    title: 'No silent edits',
    lead: 'What if a new claim clashes with an old record? It will not quietly erase the old row. Contradiction self-check → human adjudication → ledger-only, never rewrite the original row: both versions are kept, and before-image, hash and timestamp stay traceable.',
    steps: [
      {
        number: '1',
        title: 'Contradiction self-check',
        desc: 'New words clash with an old record? It spots the clash first and flags it for you.',
      },
      {
        number: '2',
        title: 'Human adjudication',
        desc: 'Which one wins is your call — it does not decide for you.',
      },
      {
        number: '3',
        title: 'Ledger-only, never rewrite the original row',
        desc: 'The old row stays untouched; a new entry is added beside it and both versions are kept.',
      },
    ],
    traceLabel: 'Before-image, hash and timestamp stay traceable',
    traceChips: ['before-image', 'hash', 'timestamp'],
    ledgerLabel:
      'Ledger illustration: “Loved it last week” and “Tired of it this week” both stay exactly as they were with no crossing out, with a human-adjudication tag and an appended entry beside them',
    lastWeekLabel: 'Last week',
    lastWeekText: 'Loved it',
    thisWeekLabel: 'This week',
    thisWeekText: 'Tired of it',
    verdictChip: 'Human adjudication',
    appendLabel: 'Appended entry · your call',
    appendText: 'Something else this week',
    keptNote: 'Both rows are kept — neither is crossed out.',
    exampleTitle: 'Loved it last week, tired of it this week',
    example:
      'In Beidou Memory, this kind of old-vs-new clash is handled like this: contradiction self-check → human adjudication → ledger-only, never rewrite the original row. Both versions stay on the books, and not a word of the old row changes.',
    mascotLabel: 'Whale Girl checking the two rows in the ledger with a calm look',
    evidenceTitle: 'Why “ledger-only, never rewrite the original row”',
    evidenceConclusion:
      'Memory needs to be not just accurate but used well — outdated entries should be updated or retired. So when a new claim comes in, it is only ledgered, never rewritten, and both versions stay on record.',
  },
};

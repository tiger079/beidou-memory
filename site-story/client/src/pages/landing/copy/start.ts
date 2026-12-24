import type { Localized } from '@client/src/i18n/lang';

export type StartStepIcon = 'home' | 'plug' | 'chat';

export interface StartStep {
  icon: StartStepIcon;
  title: string;
  body: string;
}

export interface StartFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface StartCopy {
  eyebrow: string;
  title: string;
  lead: string;
  stepsTitle: string;
  steps: StartStep[];
  faqTitle: string;
  faq: StartFaqItem[];
  repoCtaTitle: string;
  repoCtaLead: string;
  repoCta: string;
  mascotLabel: string;
}

export const startCopy: Localized<StartCopy> = {
  zh: {
    eyebrow: '怎么开始',
    title: '三步，把记忆接上',
    lead: '选好住哪儿、连上你的智能体、然后照常聊天——记忆会自己长出来。',
    stepsTitle: '三步就够',
    steps: [
      {
        icon: 'home',
        title: '选个住处',
        body: '自部署：克隆仓库、填一个数据库密码，一条命令跑起来。',
      },
      {
        icon: 'plug',
        title: '接上你的智能体',
        body: 'MCP 或 REST，常用客户端都能连。',
      },
      {
        icon: 'chat',
        title: '照常聊天',
        body: '记忆自己长出来。',
      },
    ],
    faqTitle: '常见问题',
    faq: [
      {
        id: 'faq-1',
        question: '它会偷偷改我的记忆吗？',
        answer:
          '不会。信念账本走三步：矛盾自检 → 人工裁决 → 只记账不改原行。前像、哈希与时间戳都可追溯，原行不会被悄悄改写。',
      },
      {
        id: 'faq-2',
        question: '换了模型、重开窗口，记忆还在吗？',
        answer:
          '在。记忆存在智能体自己的库里，不跟着聊天窗口走；换模型、重开窗口都还在。',
      },
      {
        id: 'faq-3',
        question: '多个智能体会串记忆吗？',
        answer:
          '不会。一智能体一库：库级隔离、凭证签发 / 吊销、逐次写入审计。',
      },
      {
        id: 'faq-4',
        question: '我的数据放在哪？',
        answer:
          '自部署。用 PostgreSQL(pgvector) + Node 22 + Docker Compose，一条命令，数据在你自己家。',
      },
      {
        id: 'faq-5',
        question: '我不写代码，能用吗？',
        answer:
          '能。不用自己敲代码：仓库「快速开始」里写好了两行发给 AI 助手的话，任选一行丢给 Claude Code、Codex、Cursor 这类 Agent，它会自己读完文档，把部署或接入做完。',
      },
    ],
    repoCtaTitle: '想看细节，去开源仓库',
    repoCtaLead: '怎么连、怎么部署，仓库里都写着。',
    repoCta: '去 GitHub 看看',
    mascotLabel: '鲸鱼娘闭眼轻笑，蓝渐变长发垂在肩头',
  },
  en: {
    eyebrow: 'Get started',
    title: 'Three steps to plug in memory',
    lead: 'Pick where it lives, connect your agent, then chat as usual — the memories grow on their own.',
    stepsTitle: 'Three steps — that’s it',
    steps: [
      {
        icon: 'home',
        title: 'Pick a home',
        body: 'Self-host: clone the repo, set one database password, and start it with one command.',
      },
      {
        icon: 'plug',
        title: 'Connect your agent',
        body: 'MCP or REST — the usual clients can connect either way.',
      },
      {
        icon: 'chat',
        title: 'Just chat',
        body: 'The memories grow on their own.',
      },
    ],
    faqTitle: 'Questions people ask',
    faq: [
      {
        id: 'faq-1',
        question: 'Will it quietly rewrite my memories?',
        answer:
          'No. The belief ledger runs in three steps: contradiction self-check → human adjudication → ledger-only entries, never rewriting the original row. Before-image, hash and timestamp stay traceable.',
      },
      {
        id: 'faq-2',
        question: 'If I switch models or reopen the window, are the memories still there?',
        answer:
          'Yes. Memories live in the agent’s own bank, not in the chat window — they stay through model swaps and reopened windows.',
      },
      {
        id: 'faq-3',
        question: 'Will several agents mix up each other’s memories?',
        answer:
          'No. One agent, one bank: database-level isolation, credential issuing and revoking, and per-write auditing.',
      },
      {
        id: 'faq-4',
        question: 'Where does my data live?',
        answer:
          'Self-hosted. It runs on PostgreSQL(pgvector) + Node 22 + Docker Compose — one command, and the data stays in your own home.',
      },
      {
        id: 'faq-5',
        question: 'I do not write code — can I still use it?',
        answer:
          'Yes. You do not have to write any code: the repo\'s Quick Start has two one-line prompts you can hand to an AI agent such as Claude Code, Codex or Cursor — it reads the docs and does the deploy or the wiring for you.',
      },
    ],
    repoCtaTitle: 'Want the details? They are in the open-source repo',
    repoCtaLead: 'How to connect, how to deploy — it is all written down there.',
    repoCta: 'View on GitHub',
    mascotLabel: 'Whale Girl smiling with eyes closed, long blue-gradient hair over her shoulders',
  },
};

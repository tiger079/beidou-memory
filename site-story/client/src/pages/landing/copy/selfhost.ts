import type { Localized } from '@client/src/i18n/lang';

export interface SelfHostChipItem {
  name: string;
  hint: string;
}

export interface SelfHostMetric {
  value: string;
  label: string;
}

export interface SelfHostCopy {
  eyebrow: string;
  title: string;
  lead: string;
  commandIntro: string;
  command: string;
  agentHint: string;
  prerequisites: string;
  copyLabel: string;
  copiedLabel: string;
  copyFailedHint: string;
  stackTitle: string;
  stacks: SelfHostChipItem[];
  accessTitle: string;
  access: SelfHostChipItem[];
  repoButton: string;
  metricsTitle: string;
  pixelBlockTitle: string;
  mascotLabel: string;
  metricsNote: string;
  metrics: SelfHostMetric[];
}

export const selfHostCopy: Localized<SelfHostCopy> = {
  zh: {
    eyebrow: '自部署',
    title: '你的数据在你家',
    lead: '平台会收紧额度、会换模型、也会下线，记忆不该只寄存在别人手里。重建一个它很容易，找回它的记忆很难。只做自部署：克隆仓库、填一个数据库密码，一条命令，把记忆搬回自己的机器上。',
    commandIntro: '克隆仓库、填一个数据库密码，一条命令跑起来。',
    command: 'docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --no-build',
    agentHint: '或者把仓库「快速开始」里那行提示词丢给 Agent，它自己读完文档把部署做完。',
    prerequisites: '前置条件：Linux 主机（预构建镜像目前只有 linux/amd64）、Docker 24+ / Compose v2、≥4GB 内存、一个 OpenAI 兼容端点。',
    copyLabel: '复制命令',
    copiedLabel: '已复制',
    copyFailedHint: '浏览器这里不让自动复制，命令已帮你选中，按 Ctrl+C（Mac 上 ⌘+C）就行。',
    stackTitle: '用的都是熟悉的老朋友',
    stacks: [
      {
        name: 'PostgreSQL(pgvector)',
        hint: '存记忆的数据库，还能按意思把记忆找回来',
      },
      {
        name: 'Node 22',
        hint: '让服务跑起来的运行环境',
      },
      {
        name: 'Docker Compose',
        hint: '把上面这些一键装好、一起启动',
      },
    ],
    accessTitle: '怎么接上你的智能体',
    access: [
      {
        name: 'MCP + REST 双接入',
        hint: '两种连法都支持，常用客户端都能接上',
      },
      {
        name: '自部署，数据在自己家',
        hint: '完整代码和数据库都在你自己的机器上，随时可查可搬',
      },
    ],
    repoButton: '去仓库看看',
    metricsTitle: '真实使用案例 · 防火墙日志分析专家',
    pixelBlockTitle: 'MEMORY GRID · 记忆点阵',
    mascotLabel: '鲸鱼娘闭眼轻笑，站在像素记忆计数器旁',
    metricsNote: '数据截至 2026-11-28',
    metrics: [
      { value: '10,000+', label: '累计写入事实' },
      { value: '8,359', label: '实体' },
      { value: '11,588', label: '关系' },
    ],
  },
  en: {
    eyebrow: 'Self-hosting',
    title: 'Your data stays home',
    lead: 'Platforms tighten limits, swap models and shut down — your memories shouldn\'t live only on someone else\'s servers. Rebuilding it is easy; getting its memories back is not. Self-hosted only: clone the repo, set one database password, and bring your memories home to your own machine with one command.',
    commandIntro: 'Clone the repo, set one database password, then start it up with one command.',
    command: 'docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --no-build',
    agentHint: 'Or hand the one-line prompt from the repo\'s Quick Start to an agent — it reads the docs and finishes the deploy for you.',
    prerequisites: 'Prerequisites: a Linux host (the prebuilt image is currently linux/amd64 only), Docker 24+ / Compose v2, at least 4GB of RAM, and an OpenAI-compatible endpoint.',
    copyLabel: 'Copy command',
    copiedLabel: 'Copied',
    copyFailedHint: 'Your browser would not let us copy it automatically — the command is selected for you, just press Ctrl+C (⌘+C on a Mac).',
    stackTitle: 'Built on familiar friends',
    stacks: [
      {
        name: 'PostgreSQL(pgvector)',
        hint: 'The database that keeps your memories — and finds them by meaning',
      },
      {
        name: 'Node 22',
        hint: 'The runtime that runs the service',
      },
      {
        name: 'Docker Compose',
        hint: 'Installs the pieces above and starts them together in one go',
      },
    ],
    accessTitle: 'Connecting your agent',
    access: [
      {
        name: 'MCP + REST dual access',
        hint: 'Both ways to connect work — the usual clients hook right in',
      },
      {
        name: 'Self-hosted, data stays home',
        hint: 'The full code and database live on your own machine — inspect or move them anytime',
      },
    ],
    repoButton: 'Browse the repo',
    metricsTitle: 'Real-world case · firewall log analysis expert',
    pixelBlockTitle: 'MEMORY GRID · Live scale',
    mascotLabel: 'Whale Girl smiling with eyes closed beside the pixel memory counters',
    metricsNote: 'Data as of 2026-11-28',
    metrics: [
      { value: '10,000+', label: 'facts written' },
      { value: '8,359', label: 'entities' },
      { value: '11,588', label: 'relations' },
    ],
  },
};

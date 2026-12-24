import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { motion, type Variants } from 'framer-motion';

import { Button } from '@/components/ui/button';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import {
  OPEN_SOURCE_REPO,
  accessCodeLines,
  accessSteps,
  agentAccessPrompt,
  agentAccessPromptNote,
} from '@/data/beidou';
import type { AccessStep } from '@/data/beidou';
import {
  DURATION,
  EASE_IN_OUT,
  EASE_OUT,
  useInViewOnce,
  useMotionTier,
} from '../motion';
import ApplyButton from './ApplyButton';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';
import { UniversalLink } from '@/shims/toolkit';

const STEP_ICONS = [KeyRound, ShieldCheck, Terminal] as const;
const COPY_RESET_MS = 2400;

type CopyState = 'idle' | 'copied' | 'error';

function fallbackCopy(text: string) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('copy failed');
}

async function copyPrompt(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      fallbackCopy(text);
      return;
    }
  }
  fallbackCopy(text);
}

function AccessConstellation() {
  const reduced = useMotionTier() === 'reduced';
  const draw: Variants = reduced
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0, pathLength: 0 },
        visible: {
          opacity: 1,
          pathLength: 1,
          transition: { duration: DURATION.reveal, ease: EASE_OUT },
        },
      };
  const fade: Variants = reduced
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: DURATION.scene, ease: EASE_OUT },
        },
      };

  return (
    <motion.div
      aria-hidden="true"
      className="pointer-events-none absolute -top-6 right-0 hidden opacity-45 lg:block"
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.3 }}
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: reduced ? 0 : 0.1 } },
      }}
    >
      <motion.svg
        width="272"
        height="176"
        viewBox="0 0 272 176"
        fill="none"
        className="text-bd-fg-muted"
      >
        <motion.path
          variants={draw}
          d="M12 156 L74 98 L132 120 L200 42 L252 64"
          stroke="currentColor"
          strokeWidth="1"
        />
        <motion.circle
          variants={fade}
          cx="74"
          cy="98"
          r="2.5"
          fill="currentColor"
        />
        <motion.circle
          variants={fade}
          cx="132"
          cy="120"
          r="2"
          fill="currentColor"
        />
        <motion.circle
          variants={fade}
          cx="252"
          cy="64"
          r="2"
          fill="currentColor"
        />
        <motion.circle
          variants={fade}
          cx="200"
          cy="42"
          r="3"
          fill="currentColor"
          className="text-bd-accent"
        />
      </motion.svg>
    </motion.div>
  );
}

function ScanHighlight() {
  const reduced = useMotionTier() === 'reduced';
  const [ref, seen] = useInViewOnce<HTMLSpanElement>(0.3);

  if (reduced) return null;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <motion.span
        className="absolute inset-y-0 left-0 w-1/3"
        style={{
          backgroundImage:
            'linear-gradient(90deg, transparent 0%, var(--bd-veil-08) 35%, var(--bd-veil-24) 50%, var(--bd-veil-08) 65%, transparent 100%)',
        }}
        initial={{ x: '-110%' }}
        animate={seen ? { x: '310%' } : { x: '-110%' }}
        transition={{ duration: 1.6, ease: EASE_IN_OUT }}
      />
    </span>
  );
}

export default function AccessSection() {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const resetTimerRef = useRef<number | null>(null);
  const [stepsRef, stepsSeen] = useInViewOnce<HTMLDivElement>(0.2);
  const reduced = useMotionTier() === 'reduced';
  const promptParts = agentAccessPrompt.split('：');

  useEffect(
    () => () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    },
    [],
  );

  const handleCopy = async () => {
    try {
      await copyPrompt(agentAccessPrompt);
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }

    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(
      () => setCopyState('idle'),
      COPY_RESET_MS,
    );
  };

  return (
    <SectionShell
      id="access"
      labelledBy="beidou-access-title"
      index="12"
      name="接入"
      className="relative overflow-hidden border-y border-bd-border"
    >
      <div className="relative">
        <AccessConstellation />
        <SectionHeading
          id="beidou-access-title"
          title="三步接入，一行指令，或自部署"
          description="开源自助：克隆仓库并 docker compose 启动，完成 /setup 安装向导，在控制台「接入」页签发凭证；也可以让 AI 助手按一行提示词代劳。"
        />
      </div>

      <Sequence className="mt-14">
        <SequenceItem>
          <Tabs defaultValue="manual" className="gap-0">
            <div className="flex flex-col gap-4 border-t border-bd-border pt-6 md:flex-row md:items-end md:justify-between">
              <h3 className="text-xl font-semibold text-bd-fg">
                仅需一行指令，在任意 Agent 接入北斗
              </h3>
              <TabsList className="h-10 w-full border border-bd-border bg-bd-veil-04 p-1 text-bd-fg-muted md:w-auto">
                <TabsTrigger
                  value="manual"
                  className="px-3 text-xs text-bd-fg-muted transition-colors hover:text-bd-fg data-[state=active]:bg-bd-veil-08 data-[state=active]:text-bd-accent-soft data-[state=active]:shadow-none md:text-sm"
                >
                  手动接入
                </TabsTrigger>
                <TabsTrigger
                  value="agent"
                  className="px-3 text-xs text-bd-fg-muted transition-colors hover:text-bd-fg data-[state=active]:bg-bd-veil-08 data-[state=active]:text-bd-accent-soft data-[state=active]:shadow-none md:text-sm"
                >
                  通过 AI Agent 接入
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="manual" className="mt-7">
              <div
                ref={stepsRef}
                className="relative border-t border-bd-border"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-[4.25rem] w-px overflow-hidden md:left-[6.5rem]"
                >
                  <motion.span
                    className="block h-full w-full origin-top bg-bd-border"
                    initial={reduced ? false : { scaleY: 0 }}
                    animate={
                      stepsSeen || reduced ? { scaleY: 1 } : { scaleY: 0 }
                    }
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: DURATION.reveal, ease: EASE_OUT }
                    }
                  />
                </span>
                {!reduced && (
                  <motion.span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-[4.25rem] -ml-1 h-2 w-2 rounded-full bg-bd-accent-soft md:left-[6.5rem]"
                    initial={{ top: '0%', opacity: 0 }}
                    animate={
                      stepsSeen
                        ? { top: '100%', opacity: 1 }
                        : { top: '0%', opacity: 0 }
                    }
                    transition={{ duration: 1.9, ease: EASE_IN_OUT }}
                  />
                )}
                <ol>
                  {accessSteps.map((step: AccessStep, index: number) => {
                    const Icon = STEP_ICONS[index] ?? Terminal;
                    return (
                      <li
                        key={step.index}
                        className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-4 border-b border-bd-border py-6 md:grid-cols-[5rem_minmax(0,1fr)] md:gap-x-6"
                      >
                        <span className="font-display text-2xl leading-none font-semibold tabular-nums text-bd-accent-soft md:text-3xl">
                          {step.index}
                        </span>
                        <div className="min-w-0 pl-4 md:pl-6">
                          <div className="flex items-start justify-between gap-4">
                            <h4 className="text-sm font-semibold text-bd-fg md:text-base">
                              {step.title}
                            </h4>
                            <Icon
                              size={15}
                              aria-hidden="true"
                              className="mt-0.5 shrink-0 text-bd-fg-muted"
                              strokeWidth={1.5}
                            />
                          </div>
                          <p className="mt-1.5 max-w-2xl text-xs leading-6 text-bd-fg-muted md:text-sm md:leading-7">
                            {step.description}
                          </p>
                          {step.commands && (
                            <div className="bd-panel-inset mt-3 overflow-x-auto rounded-xl p-4">
                              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-6 text-bd-fg">
                                <code>
                                  {step.commands.join('\n')}
                                </code>
                              </pre>
                              <p className="mt-3 border-t border-bd-border pt-3 text-xs leading-5 text-bd-fg-muted">
                                .env 必改：DB_PASSWORD、LLM_BASE_URL（要带 /v1）、LLM_API_KEY、LLM_CHAT_MODEL、LLM_EMBED_MODEL、LLM_EMBED_DIMS（维度必须与模型实际输出一致，否则语义召回静默失效）；随后打开{' '}
                                <code className="font-mono text-bd-fg">
                                  http://&lt;host&gt;:8080/setup
                                </code>{' '}
                                填入一次性 token 完成向导。
                              </p>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
              <p className="mt-4 text-xs leading-5 text-bd-fg-muted">
                详细见{' '}
                <UniversalLink
                  to={OPEN_SOURCE_REPO}
                  target="_blank"
                  rel="noreferrer"
                  className="text-bd-accent-soft underline decoration-bd-border underline-offset-4 transition-colors hover:text-bd-accent"
                >
                  README
                </UniversalLink>
                。
              </p>
            </TabsContent>

            <TabsContent value="agent" className="mt-7">
              <p className="text-sm leading-7 text-bd-fg-muted">
                将下方提示词复制给你的 AI 助手（Claude Code、Codex、Cursor、Trae
                等），它会自动完成接入。
              </p>
              <div className="bd-panel-inset relative mt-4 overflow-hidden rounded-2xl">
                <ScanHighlight />
                <div className="flex items-center justify-between gap-3 border-b border-bd-border px-4 py-3 md:px-5">
                  <span className="text-xs text-bd-fg-muted">
                    提示词 · 一行指令
                  </span>
                  <span className="font-display text-xs text-bd-accent-soft">
                    CLI / AGENT
                  </span>
                </div>
                <div className="p-4 md:p-6">
                  <code className="block whitespace-pre-wrap font-mono text-xs leading-6 text-bd-fg md:text-sm">
                    <span className="block">{promptParts[0]}：</span>
                    <span className="block break-all">
                      {promptParts.slice(1).join('：')}
                    </span>
                  </code>
                  <p className="mt-3 text-xs leading-5 text-bd-fg-muted">
                    {agentAccessPromptNote}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-bd-fg-muted">
                    文档补充：{' '}
                    <code className="font-mono text-bd-fg">
                      docs/connect-with-agent.md
                    </code>{' '}
                    增加 Claude Desktop（mcp-remote 桥接）与鉴权 / SSE
                    说明；本地模型接入见{' '}
                    <code className="font-mono text-bd-fg">
                      docs/local-models.md
                    </code>
                    （Ollama / vLLM）。
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      onClick={handleCopy}
                      className="h-10 rounded-md bg-bd-accent px-5 text-sm font-medium text-bd-bg hover:bg-bd-accent-soft focus-visible:ring-bd-accent-soft"
                    >
                      {copyState === 'copied' ? (
                        <Check size={15} aria-hidden="true" />
                      ) : (
                        <Copy size={15} aria-hidden="true" />
                      )}
                      {copyState === 'copied' ? '已复制' : '复制提示词'}
                    </Button>
                    <span
                      role="status"
                      aria-live="polite"
                      className="min-h-5 text-xs leading-5 text-bd-fg-muted"
                    >
                      {copyState === 'copied'
                        ? '已复制，可粘贴给 AI 助手'
                        : copyState === 'error'
                          ? '复制失败，请手动选择上方文本'
                          : ''}
                    </span>
                  </div>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </SequenceItem>
      </Sequence>

      <Sequence className="mt-16">
        <SequenceItem className="grid gap-8 border-t border-bd-border pt-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
          <div className="flex flex-col">
            <p className="font-display text-xs tracking-[0.16em] text-bd-accent-soft">
              OPEN SOURCE · MIT
            </p>
            <h3 className="mt-3 text-xl font-semibold text-bd-fg">
              接入只走 API，凭证自己签发
            </h3>
            <p className="mt-3 max-w-md text-sm leading-7 text-bd-fg-muted">
              接入只走 API 连接这一种形态。一智能体一凭证，跨库访问在网关层拦截；库级隔离与脱敏默认强制。自部署与托管同源。
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ApplyButton label="快速开始" />
              <Button
                asChild
                variant="outline"
                className="h-10 border-bd-border bg-transparent px-4 text-sm text-bd-fg transition-colors hover:bg-bd-veil-08 hover:text-bd-accent-soft"
              >
                <UniversalLink to="#security">
                  看安全边界
                  <ArrowRight size={14} aria-hidden="true" />
                </UniversalLink>
              </Button>
            </div>
          </div>

          <div
            id="access-code"
            className="bd-panel-inset relative scroll-mt-24 overflow-hidden rounded-2xl"
          >
            <ScanHighlight />
            <div className="flex items-center justify-between gap-3 border-b border-bd-border px-5 py-3.5 md:px-6">
              <span className="flex items-center gap-2 text-xs text-bd-fg-muted">
                <Terminal size={13} aria-hidden="true" />
                接入伪代码 · 4 行
              </span>
              <span className="text-xs text-bd-fg-muted">
                示例不含真实密钥
              </span>
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-xs leading-7 text-bd-fg-muted md:p-6">
              <code>
                {accessCodeLines.map((line) => (
                  <span key={line.code} className="block whitespace-pre-wrap">
                    <span className="text-bd-accent-soft">{line.code}</span>
                    <span className="ml-3 text-bd-fg-muted">
                      # {line.comment}
                    </span>
                  </span>
                ))}
              </code>
            </pre>
            <div className="border-t border-bd-border px-5 py-3.5 text-xs leading-5 text-bd-fg-muted md:px-6">
              凭证放环境变量，由服务端读取；记忆库 ID 与凭证绑定，前端不接触密钥。
            </div>
          </div>
        </SequenceItem>
      </Sequence>

      <Sequence className="mt-16">
        <SequenceItem>
          <div
            id="open-source"
            className="scroll-mt-24 border-t border-bd-border pt-10"
          >
            <div className="grid gap-10 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h3 className="text-xl font-semibold text-bd-fg">
                    开源，也可以自己部署
                  </h3>
                  <span className="rounded-full border border-bd-border bg-bd-veil-08 px-2.5 py-1 text-xs text-bd-accent-soft">
                    MIT
                  </span>
                </div>
                <p className="mt-3 text-sm leading-7 text-bd-fg-muted">
                  托管与自部署同源，自部署自带 MCP；仓库公开，MIT 许可。
                </p>
                <p className="mt-5 text-sm text-bd-fg-muted">
                  GitHub 公开仓库
                </p>
                <UniversalLink
                  to="https://github.com/tiger079/beidou-memory"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex max-w-full items-center gap-2 break-all text-sm text-bd-accent-soft underline decoration-bd-border underline-offset-4 transition-colors hover:text-bd-accent"
                >
                  github.com/tiger079/beidou-memory
                  <ArrowRight
                    size={13}
                    aria-hidden="true"
                    className="shrink-0 -rotate-45"
                  />
                </UniversalLink>
                <div className="mt-5 border-t border-bd-border pt-4">
                  <div className="flex flex-wrap items-baseline gap-2 text-sm">
                    <span className="text-bd-fg-muted">当前版本</span>
                    <span className="font-display text-bd-accent-soft">
                      <Ticker value="v1.95.0" />
                    </span>
                    <span className="text-bd-fg-muted">·</span>
                    <span className="font-display text-bd-fg-muted">
                      2026-12-18
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-6 text-bd-fg-muted">
                    中 /
                    英双语覆盖控制台（全局总览 / 智能体 / 实体星座 / 接入 /
                    治理）、安装向导（六步）与开场动画；向导第一步可切换中文 /
                    English，选择写入{' '}
                    <code className="inline-block whitespace-nowrap font-mono text-bd-accent-soft">
                      localStorage['beidou-lang']
                    </code>{' '}
                    并持久化。
                  </p>
                </div>
              </div>

              <div className="border-t border-bd-border pt-6 lg:border-l lg:border-t-0 lg:pl-12 lg:pt-0">
                <div className="flex items-center gap-2 text-sm text-bd-fg-muted">
                  <Terminal size={13} aria-hidden="true" />
                  预构建镜像 · Docker
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <code className="max-w-full rounded-full border border-bd-border bg-bd-veil-04 px-2.5 py-1 font-mono text-xs text-bd-accent-soft">
                    ghcr.io/tiger079/beidou-memory:<wbr />
                    latest
                  </code>
                  <code className="max-w-full rounded-full border border-bd-border bg-bd-veil-04 px-2.5 py-1 font-mono text-xs text-bd-accent-soft">
                    ghcr.io/tiger079/beidou-memory:<wbr />
                    1.95.0
                  </code>
                </div>
                <pre className="bd-panel-inset mt-4 overflow-x-auto rounded-xl p-4 font-mono text-xs leading-6 text-bd-fg-muted">
                  <code className="block whitespace-pre-wrap break-words">
                    {`git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou\n`}
                    {`cp deploy/docker/env.example deploy/docker/.env\n`}
                    {`docker compose -f deploy/docker/docker-compose.yml `}
                    <span className="whitespace-nowrap">pull app</span>
                    {'\n'}
                    {`docker compose -f deploy/docker/docker-compose.yml `}
                    <span className="whitespace-nowrap">up -d --no-build</span>
                  </code>
                </pre>
                <p className="mt-3 text-xs leading-5 text-bd-fg-muted">
                  四条命令：克隆并进入目录、复制 env 模板、拉取并启动；起容器前先填好{' '}
                  <code className="font-mono text-bd-fg">deploy/docker/.env</code>{' '}
                  里的 DB_PASSWORD 与 LLM_* 六个键（LLM_BASE_URL 要带 /v1，LLM_EMBED_DIMS 必须与模型一致）。需要固定版本时把 tag 换成{' '}
                  <code className="font-mono text-bd-fg">1.95.0</code>。
                </p>
              </div>
            </div>
          </div>
        </SequenceItem>
      </Sequence>
    </SectionShell>
  );
}

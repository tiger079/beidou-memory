import { useState } from 'react';
import { BorderBeam } from 'border-beam';
import { ArrowRight, Check, ExternalLink, Terminal } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { OPEN_SOURCE_REPO } from '@/data/beidou';
import { cn } from '@/lib/utils';
import usePrefersReducedMotion from '@/hooks/usePrefersReducedMotion';
import { UniversalLink } from '@/shims/toolkit';

interface ApplyButtonProps {
  label?: string;
  tone?: 'solid' | 'outline';
  className?: string;
  beam?: boolean;
}

interface QuickStep {
  command: string | null;
  note?: string;
}

const STEPS: QuickStep[] = [
  {
    command:
      'git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou',
  },
  {
    command: 'cp deploy/docker/env.example deploy/docker/.env',
    note: '填 DB_PASSWORD、LLM_BASE_URL（要带 /v1）、LLM_API_KEY、LLM_CHAT_MODEL、LLM_EMBED_MODEL、LLM_EMBED_DIMS（维度必须与模型实际输出一致，否则语义召回静默失效）',
  },
  {
    command: 'docker compose -f deploy/docker/docker-compose.yml pull app',
  },
  {
    command: 'docker compose -f deploy/docker/docker-compose.yml up -d --no-build',
  },
  {
    command:
      'docker exec "$(docker compose -f deploy/docker/docker-compose.yml ps -q app)" cat /app/config/setup-token',
    note: '打开 http://<host>:8080/setup，填入这个一次性 token 完成安装向导（探模型 → 校验维度 → 建管理员账号 → 自动重启）',
  },
  {
    command: null,
    note: '在控制台「接入」页签发凭证，用 MCP / REST 接入任意智能体；数据与凭证留在自己的内网。',
  },
];

export default function ApplyButton({
  label = '快速开始',
  tone = 'solid',
  className,
  beam = false,
}: ApplyButtonProps) {
  const [open, setOpen] = useState(false);
  const reduceMotion = usePrefersReducedMotion();

  const trigger = (
    <DialogTrigger asChild>
      <Button
        className={cn(
          'h-10 gap-2 px-5 text-sm font-medium transition-transform duration-150 active:scale-[0.97]',
          tone === 'solid'
            ? 'bg-bd-accent text-bd-bg hover:bg-bd-accent-soft'
            : 'border border-bd-border bg-bd-veil-04 text-bd-fg-muted hover:bg-bd-veil-08 hover:text-bd-fg',
          className,
        )}
      >
        {label}
        <ArrowRight size={15} strokeWidth={1.8} />
      </Button>
    </DialogTrigger>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {beam ? (
        <BorderBeam
          size="pulse-outside"
          colorVariant="sunset"
          theme="dark"
          strength={0.34}
          duration={4.6}
          staticColors
          active={!reduceMotion}
          borderRadius={6}
          className="inline-flex"
        >
          {trigger}
        </BorderBeam>
      ) : (
        trigger
      )}

      <DialogContent className="bd-panel max-h-[86vh] gap-5 overflow-y-auto rounded-2xl p-6 text-bd-fg sm:max-w-lg sm:p-8">
        <DialogHeader className="gap-3 text-left">
          <span className="w-fit rounded-full border border-bd-border bg-bd-veil-08 px-2.5 py-1 text-xs text-bd-accent-soft">
            MIT 开源许可
          </span>
          <DialogTitle className="text-2xl font-semibold text-bd-fg">
            快速开始北斗
          </DialogTitle>
          <DialogDescription className="text-sm leading-6 text-bd-fg-muted">
            前置：Linux 主机、Docker Compose v2、4 核 8 GB 以上、一个 OpenAI 兼容端点。克隆仓库、填好 env、启动服务，用一次性 token 完成安装向导，再在控制台签下自己的凭证。
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-3">
          {STEPS.map((step: QuickStep, index: number) => (
            <li
              key={index}
              className="flex gap-3 text-sm leading-6 text-bd-fg-muted"
            >
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-bd-border bg-bd-veil-08 font-display text-xs text-bd-accent-soft">
                {String(index + 1).padStart(2, '0')}
              </span>
              <div className="min-w-0">
                {step.command && (
                  <code className="block break-all font-mono text-xs leading-6 text-bd-fg">
                    {step.command}
                  </code>
                )}
                {step.note && (
                  <p className="mt-1 text-xs leading-5 text-bd-fg-muted">
                    {step.note}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>

        <p className="text-xs leading-5 text-bd-fg-muted">
          完整步骤、.env 必改键与排障见{' '}
          <UniversalLink
            to={`${OPEN_SOURCE_REPO}#快速开始`}
            target="_blank"
            rel="noreferrer"
            className="text-bd-accent-soft underline decoration-bd-border underline-offset-4 transition-colors hover:text-bd-accent"
          >
            README · 快速开始
          </UniversalLink>
          。
        </p>

        <div className="bd-panel-inset rounded-xl p-4 text-xs leading-6 text-bd-fg-muted">
          <p className="flex items-start gap-2">
            <Check size={13} className="mt-1 shrink-0 text-bd-accent" />
            一个 Postgres(pgvector) + 一个 app 容器；数据与凭证留在自己的内网。
          </p>
          <p className="mt-2 flex items-start gap-2">
            <Check size={13} className="mt-1 shrink-0 text-bd-accent" />
            自部署自带原生 MCP 端点，同时提供 REST；可接任意 OpenAI 兼容端点。
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            asChild
            className="h-10 flex-1 bg-bd-accent text-sm font-medium text-bd-bg transition-transform duration-150 hover:bg-bd-accent-soft active:scale-[0.97]"
          >
            <UniversalLink
              to={OPEN_SOURCE_REPO}
              target="_blank"
              rel="noreferrer"
            >
              <Terminal size={14} />
              在 GitHub 查看
              <ExternalLink size={13} />
            </UniversalLink>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            className="h-10 border-bd-border bg-transparent text-sm text-bd-fg-muted transition-transform duration-150 hover:bg-bd-veil-08 hover:text-bd-fg active:scale-[0.97]"
          >
            关闭
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

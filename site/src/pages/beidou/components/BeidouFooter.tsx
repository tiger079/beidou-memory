import { ExternalLink } from 'lucide-react';

import BeidouMark from '@/components/brand/BeidouMark';
import { OPEN_SOURCE_REPO } from '@/data/beidou';
import { UniversalLink } from '@/shims/toolkit';

interface FooterLink {
  label: string;
  href: string;
}

const FOOTER_LINKS: FooterLink[] = [
  { label: '接入', href: '#access' },
  { label: '数据与时间线', href: '#data' },
  { label: 'GitHub 仓库', href: OPEN_SOURCE_REPO },
];

export default function BeidouFooter() {
  return (
    <footer className="relative border-t border-bd-border">
      <div className="mx-auto max-w-7xl px-6 py-14 md:px-10 md:py-16">
        <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <BeidouMark />
              <span className="text-lg font-semibold text-bd-fg">北斗</span>
              <span className="font-display text-xs tracking-[0.3em] text-bd-fg-muted">
                BEIDOU
              </span>
            </div>
            <p className="mt-4 text-sm text-bd-fg-muted">知识如星，彼此相连。</p>
            <p className="mt-1 font-display text-xs tracking-[0.22em] text-bd-fg-muted">
              BEIDOU — KNOWLEDGE, CONNECTED
            </p>
          </div>

          <div className="flex flex-col gap-5 md:items-end">
            <nav
              aria-label="页脚链接"
              className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-bd-fg-muted"
            >
              {FOOTER_LINKS.map((link: FooterLink) => {
                const isExternal = link.href.startsWith('http');
                return (
                  <UniversalLink
                    key={link.href}
                    to={link.href}
                    target={isExternal ? '_blank' : undefined}
                    rel={isExternal ? 'noreferrer' : undefined}
                    className="inline-flex min-h-6 items-center gap-1.5 transition-colors hover:text-bd-fg"
                  >
                    {link.label}
                    {isExternal && <ExternalLink size={13} />}
                  </UniversalLink>
                );
              })}
            </nav>
            <div className="flex flex-col gap-1.5 text-xs leading-5 text-bd-fg-muted md:text-right">
              <p>
                开源企业级多智能体记忆层 ·{' '}
                <span className="font-display">v1.95.0</span>
              </p>
              <p>MIT · 自部署 / 托管同源 · 作者 武子涵</p>
              <p>
                <span className="font-display">2026</span> 年 11 月上线 · 12
                月开源
              </p>
            </div>
          </div>
        </div>

        <div className="bd-rule mt-10" />
        <div className="mt-6 flex flex-col gap-2 text-xs text-bd-fg-muted md:flex-row md:items-center md:justify-between">
          <span>
            © <span className="font-display">2026</span> 北斗 · 记忆中枢
          </span>
          <span>
            数据截至 <span className="font-display">2026-11-28</span> ·
            实测案例非全量统计
          </span>
        </div>
      </div>
    </footer>
  );
}

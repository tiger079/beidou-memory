import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

import BeidouMark from '@/components/brand/BeidouMark';
import { Button } from '@/components/ui/button';
import ApplyButton from '@/pages/beidou/components/ApplyButton';
import { UniversalLink } from '@/shims/toolkit';

const NAV_ITEMS = [
  { label: '差异', href: '#compare' },
  { label: '定位', href: '#position' },
  { label: '架构', href: '#architecture' },
  { label: '召回', href: '#recall' },
  { label: '安全', href: '#security' },
  { label: '接入', href: '#access' },
  { label: '故事版', href: './story/' },
];

export default function BrandHeader() {
  const { pathname } = useLocation();
  const isHome = pathname === '/' || pathname === '';
  const [navOpen, setNavOpen] = useState(false);

  return (
    <header className="bd-header fixed inset-x-0 top-0 z-50 border-b border-bd-border">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6 md:px-10">
        <Link
          to="/"
          className="rounded-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/55 flex shrink-0 items-center gap-3"
          aria-label="北斗首页"
        >
          <BeidouMark />
          <span className="text-base font-semibold tracking-wide text-bd-fg">
            北斗
          </span>
          <span className="hidden font-display text-xs tracking-[0.24em] text-bd-fg-muted sm:inline">
            BEIDOU
          </span>
        </Link>

        {isHome && (
          <nav
            aria-label="章节导航"
            className="hidden items-center gap-1 lg:flex"
          >
            {NAV_ITEMS.map((item) => (
              <UniversalLink
                key={item.href}
                to={item.href}
                className="rounded-full px-3 py-1.5 text-xs text-bd-fg-muted transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/55 hover:bg-bd-veil-04 hover:text-bd-fg"
              >
                {item.label}
              </UniversalLink>
            ))}
          </nav>
        )}

        {isHome && (
          <Button
            type="button"
            variant="ghost"
            aria-label={navOpen ? '关闭章节导航' : '展开章节导航'}
            aria-expanded={navOpen}
            aria-controls="mobile-chapter-nav"
            onClick={() => setNavOpen((open: boolean) => !open)}
            className="h-9 w-9 rounded-full border border-bd-border bg-transparent text-bd-fg-muted hover:bg-bd-veil-04 hover:text-bd-fg lg:hidden"
          >
            {navOpen ? <X size={16} /> : <Menu size={16} />}
          </Button>
        )}

        {isHome ? (
          <div className="flex shrink-0 items-center gap-3">
            <ApplyButton label="快速开始" className="h-9 px-4 text-xs" />
          </div>
        ) : (
          <Link
            to="/"
            className="text-xs text-bd-fg-muted transition-colors hover:text-bd-fg"
          >
            返回介绍页
          </Link>
        )}
      </div>

      {isHome && navOpen && (
        <nav
          id="mobile-chapter-nav"
          aria-label="章节导航"
          className="bd-header absolute inset-x-0 top-full border-b border-bd-border lg:hidden"
        >
          <div className="mx-auto flex max-w-7xl flex-col px-6 py-2">
            {NAV_ITEMS.map((item) => (
              <UniversalLink
                key={item.href}
                to={item.href}
                onClick={() => setNavOpen(false)}
                className="flex min-h-11 items-center rounded-lg px-2 text-sm text-bd-fg-muted transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/55 hover:bg-bd-veil-04 hover:text-bd-fg"
              >
                {item.label}
              </UniversalLink>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}

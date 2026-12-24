import React, { useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { ArrowUpRight, Menu as MenuIcon, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import {
  MascotModeProvider,
  useMascotMode,
} from '@client/src/components/mascot/MascotModeContext';
import PageMeta from '@client/src/components/PageMeta';
import FlyingLogo from '@client/src/components/landing/FlyingLogo';
import {
  LanguageProvider,
  useLanguage,
} from '@client/src/i18n/LanguageContext';
import type { Localized } from '@client/src/i18n/lang';
import { CHARACTER_ATTRIBUTION_ZH, REPO_URL } from '@client/src/pages/landing/site';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { UniversalLink } from '@/shims/toolkit';

interface ChromeCopy {
  brand: string;
  mascotLabel: string;
  nav: { label: string; href: string }[];
  github: string;
  githubAria: string;
  switchToZh: string;
  switchToEn: string;
  menuOpen: string;
  menuClose: string;
  navLabel: string;
  pixelModeOn: string;
  pixelModeOff: string;
  tagline: string;
  footerNote: string;
}

const copy: Localized<ChromeCopy> = {
  zh: {
    brand: '北斗记忆',
    mascotLabel: '鲸鱼娘头像：蓝渐变长发、头鳍与女仆发饰，自然微笑',
    nav: [
      { label: '小剧场', href: '#theater' },
      { label: '人设预设', href: '#persona' },
      { label: '它记得什么', href: '#memory' },
      { label: '怎么想起来', href: '#recall' },
      { label: '你的数据在你家', href: '#selfhost' },
      { label: '怎么开始', href: '#start' },
      { label: '技术版', href: '../' },
    ],
    github: 'GitHub',
    githubAria: '在 GitHub 查看开源仓库',
    switchToZh: '切换到中文',
    switchToEn: '切换到英文',
    menuOpen: '打开章节导航',
    menuClose: '收起章节导航',
    navLabel: '章节导航',
    pixelModeOn: '像素模式：关，点击开启',
    pixelModeOff: '像素模式：开，点击切回高清',
    tagline: '记忆没丢，它还是它。',
    footerNote: '开源项目 · 自部署，数据在自己家',
  },
  en: {
    brand: 'Beidou Memory',
    mascotLabel: 'Whale Girl avatar: long blue-gradient hair, head fins and maid headdress, smiling warmly',
    nav: [
      { label: 'Story', href: '#theater' },
      { label: 'Persona', href: '#persona' },
      { label: 'What it remembers', href: '#memory' },
      { label: 'How it recalls', href: '#recall' },
      { label: 'Self-host', href: '#selfhost' },
      { label: 'Get started', href: '#start' },
      { label: 'Technical', href: '../' },
    ],
    github: 'GitHub',
    githubAria: 'View the open-source repository on GitHub',
    switchToZh: 'Switch to Chinese',
    switchToEn: 'Switch to English',
    menuOpen: 'Open section navigation',
    menuClose: 'Close section navigation',
    navLabel: 'Sections',
    pixelModeOn: 'Pixel mode: off, click to turn on',
    pixelModeOff: 'Pixel mode: on, click to switch back to HD',
    tagline: 'The memories stay. It is still your agent.',
    footerNote: 'Open source · Self-hosted, your data stays home',
  },
};

const ATTRIBUTION_EN =
  'Whale Girl character originates from community fan creation — original 「溟月」@上善无形, DeepSeek-element fan creation @ZipZipPipe, CC BY-NC-SA 4.0.';
const ASSET_CREDIT_ZH =
  '设定图补全：lmy414（ai-chan-sheets）· 像素动作帧：dsh-pixel-pet contributors · CC BY-NC-SA 4.0';
const ASSET_CREDIT_EN =
  'Character sheets completed by lmy414 (ai-chan-sheets) · Pixel animation frames: dsh-pixel-pet contributors · CC BY-NC-SA 4.0.';

const scrollToTop = (event: React.MouseEvent<HTMLAnchorElement>): void => {
  event.preventDefault();
  const reduce: boolean = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
};

const SiteChrome: React.FC = () => {
  const { lang, setLang } = useLanguage();
  const { pixel, togglePixel } = useMascotMode();
  const t: ChromeCopy = copy[lang];
  const pixelLabel: string = pixel ? t.pixelModeOff : t.pixelModeOn;
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [scrolled, setScrolled] = useState<boolean>(false);
  const [logoDocked, setLogoDocked] = useState<boolean>(false);
  const logoRef = useRef<HTMLButtonElement | null>(null);
  const reduced: boolean = usePrefersReducedMotion();

  useEffect((): (() => void) => {
    const onScroll = (): void => {
      setScrolled(window.scrollY > 40);
      setLogoDocked(!reduced && window.scrollY > 699);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return (): void => {
      window.removeEventListener('scroll', onScroll);
    };
  }, [reduced]);

  useEffect((): (() => void) | undefined => {
    if (!menuOpen) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return (): void => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <div className="flex min-h-screen flex-col">
      <PageMeta />
      <header
        data-scrolled={scrolled ? 'true' : 'false'}
        className="group sticky top-0 z-50 border-b border-transparent bg-transparent transition-[background-color,border-color,backdrop-filter] duration-[var(--dur-fast)] data-[scrolled=true]:border-border data-[scrolled=true]:bg-background/85 data-[scrolled=true]:backdrop-blur-md"
      >
        <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-3 px-5 md:px-8">
          <div className="flex items-center gap-1.5">
            <button
              ref={logoRef}
              type="button"
              className={cn(
                'pixel-toggle-btn transition-opacity',
                logoDocked && 'pointer-events-none opacity-0',
              )}
              onClick={togglePixel}
              aria-pressed={pixel}
              aria-label={pixelLabel}
              aria-hidden={logoDocked}
              tabIndex={logoDocked ? -1 : 0}
              title={pixelLabel}
            >
              <WhaleMascot
                mood="happy"
                pixelState="idle"
                variant="avatar"
                size={64}
                animated={false}
                interactive={false}
                label={t.mascotLabel}
              />
            </button>
            <UniversalLink
              to="/"
              onClick={scrollToTop}
              className="flex items-center rounded-full px-1 py-0.5"
              aria-label={t.brand}
            >
              <span className="font-display hidden text-lg text-background transition-colors group-data-[scrolled=true]:text-foreground sm:inline">
                {t.brand}
              </span>
            </UniversalLink>
          </div>
          <nav className="hidden items-center gap-5 lg:flex" aria-label="sections">
            {t.nav.map((item: { label: string; href: string }) => (
              <UniversalLink
                key={item.href}
                to={item.href}
                className="text-sm text-background/75 transition-colors hover:text-background group-data-[scrolled=true]:text-muted-foreground group-data-[scrolled=true]:hover:text-primary"
              >
                {item.label}
              </UniversalLink>
            ))}
          </nav>
          <div className="flex items-center gap-2 md:gap-3">
            <div
              className="flex items-center rounded-full bg-background/10 p-1 transition-colors group-data-[scrolled=true]:bg-muted"
              role="group"
              aria-label="language"
            >
              <button
                type="button"
                aria-label={t.switchToZh}
                aria-pressed={lang === 'zh'}
                onClick={() => setLang('zh')}
                className={cn(
                  'inline-flex min-h-8 min-w-11 items-center justify-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  lang === 'zh'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-background/75 hover:text-background group-data-[scrolled=true]:text-muted-foreground group-data-[scrolled=true]:hover:text-foreground',
                )}
              >
                中文
              </button>
              <button
                type="button"
                aria-label={t.switchToEn}
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}
                className={cn(
                  'inline-flex min-h-8 min-w-11 items-center justify-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  lang === 'en'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-background/75 hover:text-background group-data-[scrolled=true]:text-muted-foreground group-data-[scrolled=true]:hover:text-foreground',
                )}
              >
                EN
              </button>
            </div>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="border-background/30 bg-background/10 text-background hover:bg-background/20 group-data-[scrolled=true]:border-border group-data-[scrolled=true]:bg-background group-data-[scrolled=true]:text-foreground group-data-[scrolled=true]:hover:bg-muted"
            >
              <UniversalLink
                to={REPO_URL}
                target="_blank"
                rel="noreferrer"
                aria-label={t.githubAria}
              >
                {t.github}
                <ArrowUpRight className="size-3.5" />
              </UniversalLink>
            </Button>
            <button
              type="button"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-background/30 bg-background/10 text-background transition-colors hover:bg-background/20 group-data-[scrolled=true]:border-border group-data-[scrolled=true]:bg-background group-data-[scrolled=true]:text-foreground group-data-[scrolled=true]:hover:bg-muted lg:hidden"
              aria-label={menuOpen ? t.menuClose : t.menuOpen}
              aria-controls="mobile-section-nav"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open: boolean) => !open)}
            >
              {menuOpen ? (
                <X size={18} aria-hidden="true" />
              ) : (
                <MenuIcon size={18} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        {menuOpen ? (
          <nav
            id="mobile-section-nav"
            aria-label={t.navLabel}
            className="absolute inset-x-0 top-full z-50 border-b border-border bg-background px-5 py-3 shadow-md lg:hidden"
          >
            <div className="mx-auto grid max-w-6xl grid-cols-2 gap-2">
              {t.nav.map((item: { label: string; href: string }) => (
                <UniversalLink
                  key={item.href}
                  to={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sea-soft hover:text-primary"
                >
                  {item.label}
                </UniversalLink>
              ))}
            </div>
          </nav>
        ) : null}
      </header>
      <FlyingLogo
        targetRef={logoRef}
        active={logoDocked}
        pixel={pixel}
        pixelLabel={pixelLabel}
        mascotLabel={t.mascotLabel}
        onToggle={togglePixel}
      />
      <main className="relative z-10 flex-1">
        <Outlet />
      </main>
      <footer className="relative z-10 border-t border-border bg-accent-light/60">
        <div className="mx-auto max-w-6xl px-5 py-10 md:px-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="pixel-toggle-btn"
                onClick={togglePixel}
                aria-pressed={pixel}
                aria-label={pixelLabel}
                title={pixelLabel}
              >
                <WhaleMascot
                  mood="welcome"
                  pixelState="waving"
                  variant="avatar"
                  size={64}
                  animated={false}
                  interactive={false}
                  label={t.mascotLabel}
                />
              </button>
              <div>
                <p className="font-display text-base text-foreground">{t.brand}</p>
                <p className="text-sm text-muted-foreground">{t.tagline}</p>
              </div>
            </div>
            <div className="flex flex-col gap-2 text-sm text-muted-foreground md:items-end">
              <UniversalLink
                to={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary transition-colors hover:text-sea-deep"
              >
                github.com/tiger079/beidou-memory
                <ArrowUpRight className="size-3.5" />
              </UniversalLink>
              <p>{t.footerNote}</p>
            </div>
          </div>
          <div className="mt-8 border-t border-border/70 pt-4 text-xs leading-relaxed text-muted-foreground">
            {lang === 'en' ? (
              <>
                <p>{ATTRIBUTION_EN}</p>
                <p>{ASSET_CREDIT_EN}</p>
                <p>{CHARACTER_ATTRIBUTION_ZH}</p>
              </>
            ) : (
              <>
                <p>{CHARACTER_ATTRIBUTION_ZH}</p>
                <p>{ASSET_CREDIT_ZH}</p>
              </>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};

const Layout: React.FC = () => {
  return (
    <LanguageProvider>
      <MascotModeProvider>
        <SiteChrome />
      </MascotModeProvider>
    </LanguageProvider>
  );
};

export default Layout;

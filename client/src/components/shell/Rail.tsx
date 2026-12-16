import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronLeft, ChevronRight, Menu } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@client/src/components/ui/sheet';
import BrandIcon from '@client/src/components/BrandIcon';
import { APP_VERSION } from '@client/src/version-notes/latest';
import { cn } from '@client/src/lib/utils';
import type { ShellNavGroup } from './shell-nav';

const COLLAPSE_KEY = 'beidou-rail-collapsed';

const readCollapsed = (): boolean => {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
};

const writeCollapsed = (collapsed: boolean): void => {
  try {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0');
  } catch {
    // 隐私模式下存储不可用，本次会话内仍然生效
  }
};

interface RailProps {
  groups: ShellNavGroup[];
  activeId: string;
  showBackToConsole: boolean;
  hrefFor: (id: string) => string;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

/**
 * 左侧图标栏（形态照 v3）：默认展开、点 aside 任意处折叠、折叠态只留图标。
 * 分组标题只在展开态出现；active 两态都给「琥珀底 + 左侧 2px 条」，不只靠颜色。
 */
const Rail = ({
  groups,
  activeId,
  showBackToConsole,
  hrefFor,
  mobileOpen,
  onMobileOpenChange,
}: RailProps) => {
  const { t } = useTranslation('shell');
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsed);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    writeCollapsed(collapsed);
  }, [collapsed]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const active = nav.querySelector<HTMLElement>('[data-rail-active="true"]');
    if (!active) return;
    const navRect = nav.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.top < navRect.top) nav.scrollTop -= navRect.top - itemRect.top;
    else if (itemRect.bottom > navRect.bottom) nav.scrollTop += itemRect.bottom - navRect.bottom;
  }, [activeId, collapsed]);

  const renderNav = (isCollapsed: boolean, id?: string) => (
    <nav
      id={id}
      ref={id ? navRef : undefined}
      aria-label={t('header.mainNav')}
      className="flex-1 overflow-y-auto px-3 pb-3 pt-4"
    >
      {showBackToConsole && (
        <>
          <Link
            to="/"
            onClick={(event) => {
              event.stopPropagation();
              onMobileOpenChange(false);
            }}
            aria-label={t('header.backToConsole')}
            className={cn(
              'flex items-center gap-2 rounded-lg text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
              isCollapsed ? 'h-9 justify-center px-0' : 'px-4 py-2',
            )}
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {isCollapsed ? (
              <span className="sr-only">{t('header.backToConsole')}</span>
            ) : (
              <span>{t('header.backToConsole')}</span>
            )}
          </Link>
          <div className="my-3 border-t border-border/70" aria-hidden />
        </>
      )}
      {groups.map((group) => (
        <div key={group.id} data-rail-group={group.id} className="mb-3 last:mb-0">
          {!isCollapsed && (
              <div className="mb-1 px-4 text-[11px] font-medium uppercase leading-4 tracking-[0.12em] text-muted-foreground">
              {t(group.titleKey)}
            </div>
          )}
          <ul className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeId === item.id;
              return (
                <li key={item.id}>
                  <Link
                    to={hrefFor(item.id)}
                    onClick={(event) => {
                      event.stopPropagation();
                      onMobileOpenChange(false);
                    }}
                    aria-current={active ? 'page' : undefined}
                    data-rail-item={item.id}
                    data-rail-active={active ? 'true' : undefined}
                    className={cn(
                      'relative flex w-full items-center gap-3 rounded-lg text-sm font-medium transition-colors duration-[120ms]',
                      isCollapsed ? 'h-11 justify-center px-0' : 'px-4 py-2.5',
                      active
                        ? isCollapsed
                          ? 'bg-primary/10 text-primary'
                          : 'bg-primary-gradient text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'absolute left-0 top-1/2 h-6 w-[2px] -translate-y-1/2 rounded-full',
                        active
                          ? isCollapsed
                            ? 'bg-primary'
                            : 'bg-primary-foreground/80'
                          : 'bg-transparent',
                      )}
                    />
                    <Icon className="h-5 w-5 shrink-0" aria-hidden />
                    {isCollapsed ? <span className="sr-only">{t(item.labelKey)}</span> : <span className="min-w-0">{t(item.labelKey)}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <aside
        onClick={() => setCollapsed((value) => !value)}
        className={cn(
          'relative hidden shrink-0 select-none flex-col border-r bg-card md:flex',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        {renderNav(collapsed, 'shell-rail-nav')}
        <div className="border-t p-3">
          <p className="mb-2 truncate px-1 text-xs text-muted-foreground" title={`北斗 v${APP_VERSION}`}>
            {collapsed ? `v${APP_VERSION}` : `北斗 v${APP_VERSION}`}
          </p>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setCollapsed((value) => !value);
            }}
            aria-expanded={!collapsed}
            aria-controls="shell-rail-nav"
            aria-label={collapsed ? t('header.expandRail') : t('header.collapseRail')}
            className={cn(
              'flex w-full items-center gap-3 rounded-lg px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : (<><ChevronLeft className="h-4 w-4" /><span>{t('header.collapseRail')}</span></>)}
          </button>
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent side="left" className="flex w-72 flex-col p-0 md:hidden">
          <div className="flex items-center gap-2 border-b px-4 py-3">
            <BrandIcon size={18} className="text-primary" />
            <SheetTitle className="truncate text-sm">北斗</SheetTitle>
          </div>
          {renderNav(false)}
          <div className="border-t p-3 text-center text-xs text-muted-foreground">
            {`北斗 v${APP_VERSION}`}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};

/** 移动端展开导航的按钮（顶栏左侧，`md` 以下可见）。 */
export const RailMenuButton = ({ onClick }: { onClick: () => void }) => {
  const { t } = useTranslation('shell');
  return (
    <Button
      variant="ghost"
      size="icon"
      className="md:hidden"
      aria-label={t('header.openNav')}
      onClick={onClick}
    >
      <Menu className="h-5 w-5" />
    </Button>
  );
};

export default Rail;

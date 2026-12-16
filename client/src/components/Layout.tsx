import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Bot,
  Compass,
  Gauge,
  Database,
  Fingerprint,
  FileText,
  Info,
  GitMerge,
  Lightbulb,
  Menu,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Search,
  Settings,
  Share2,
  Layers,
  History,
  Zap,
  Scale,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@client/src/components/ui/sheet';
import BrandIcon from '@client/src/components/BrandIcon';
import AppBackdrop from '@client/src/components/AppBackdrop';
import { BankProvider, useBanks } from '@client/src/components/memory/BankContext';
import {
  BANK_VIEW_PATHS,
  viewOfLocation,
  type BankView,
} from '@client/src/components/memory/bank-views';
import { hrefForBankView } from '@client/src/components/memory/view-params-memory';
import { SELF_HOST_BUILD } from '@client/src/runtime-flags';
import BankSelector from '@client/src/components/memory/BankSelector';
import { APP_VERSION } from '@client/src/version-notes/latest';
import { cycleMotionMode, useMotionState } from '@client/src/platform/motion-preference';
import LanguageEntry from '@client/src/components/LanguageEntry';

interface NavItem {
  labelKey: string;
  icon: string;
  /** 库内视图：地址由当前库 + 视图拼成，active 按 view 参数判定 */
  view?: BankView;
  /** 全局页：直接路径 */
  to?: string;
}

const NAV_GROUPS: { labelKey: string; items: NavItem[] }[] = [
  {
    labelKey: 'groups.overview',
    items: [
      { to: '/', labelKey: 'items.globalOverview', icon: 'Gauge' },
      { view: 'home', labelKey: 'items.bankOverview', icon: 'Compass' },
      { view: 'profile', labelKey: 'items.profile', icon: 'Fingerprint' },
    ],
  },
  {
    labelKey: 'groups.data',
    items: [
      { view: 'memories', labelKey: 'items.memories', icon: 'Database' },
      { view: 'mental-models', labelKey: 'items.mentalModels', icon: 'NotebookPen' },
      { view: 'entities', labelKey: 'items.entities', icon: 'Share2' },
      { view: 'skills', labelKey: 'items.skillCards', icon: 'Zap' },
    ],
  },
  {
    labelKey: 'groups.reasoning',
    items: [
      { view: 'recall', labelKey: 'items.recallDebug', icon: 'Search' },
      { view: 'reflect', labelKey: 'items.reflect', icon: 'Lightbulb' },
    ],
  },
  {
    labelKey: 'groups.governance',
    items: [
      { view: 'consolidation', labelKey: 'items.consolidation', icon: 'Layers' },
      { view: 'contradictions', labelKey: 'items.contradictions', icon: 'Scale' },
      { view: 'entity-merge', labelKey: 'items.entityMerge', icon: 'GitMerge' },
    ],
  },
  {
    labelKey: 'groups.ops',
    items: [
      { view: 'operations', labelKey: 'items.bankTasks', icon: 'Bot' },
      { view: 'documents', labelKey: 'items.documents', icon: 'FileText' },
      { view: 'audit', labelKey: 'items.bankAudit', icon: 'ScrollText' },
      { to: '/ops', labelKey: 'items.ops', icon: 'Activity' },
    ],
  },
  {
    labelKey: 'groups.system',
    items: [
      // 部署与体检只在自部署构建出现：托管形态没有 /api/setup/*
      // `/setup` 未初始化时是安装向导，已初始化后跳转 `/setup/health`
      ...(SELF_HOST_BUILD
        ? [{ to: '/setup', labelKey: 'items.setup', icon: 'Stethoscope' }]
        : []),
      { to: '/settings', labelKey: 'items.settings', icon: 'Settings' },
      { to: '/version-notes', labelKey: 'items.versionNotes', icon: 'History' },
    ],
  },
];

const ICONS: Record<string, typeof Activity> = {
  Settings,
  Fingerprint,
  Gauge,
  Compass,
  Search,
  Lightbulb,
  Database,
  NotebookPen,
  FileText,
  Share2,
  GitMerge,
  Bot,
  ScrollText,
  Activity,
  Layers,
  History,
  Zap,
  Scale,
  Stethoscope,
};

const MotionEntry = ({
  collapsed,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) => {
  const { t } = useTranslation('nav');
  const motion = useMotionState();
  const reason =
    motion.mode === 'auto'
      ? motion.systemReduced
        ? t('motion.autoReduced')
        : t('motion.autoPlaying')
      : motion.disabled
        ? t('motion.forcedOff')
        : t('motion.forcedOn');

  return (
    <div className="border-t p-3">
      <button
        type="button"
        onClick={() => {
          cycleMotionMode();
          onNavigate?.();
        }}
        aria-pressed={!motion.disabled}
        aria-label={t('motion.aria', { reason })}
        className={`flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:text-foreground ${
          collapsed ? 'justify-center' : ''
        }`}
      >
        <Sparkles className="h-4 w-4 shrink-0" aria-hidden />
        {!collapsed && (
          <span className="flex min-w-0 flex-col gap-0.5">
            <span>{t('motion.label')}</span>
            <span className="truncate font-mono text-xs text-muted-foreground">
              {reason}
            </span>
          </span>
        )}
        {collapsed && <span className="sr-only">{reason}</span>}
      </button>
    </div>
  );
};

const AboutEntry = ({
  collapsed,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) => {
  const { t } = useTranslation('nav');
  const location = useLocation();
  const isActive: boolean = location.pathname.replace(/\/+$/, '') === '/about';
  return (
    <div className="border-t p-3">
      <Link
        to="/about"
        onClick={onNavigate}
        aria-current={isActive ? 'page' : undefined}
        className={`flex items-center gap-2.5 rounded-2xl px-3 py-2 text-sm transition-colors ${
          isActive
            ? 'bg-accent font-medium text-foreground'
            : 'text-muted-foreground hover:text-foreground'
        } ${collapsed ? 'justify-center' : ''}`}
      >
        <Info className="h-4 w-4 shrink-0" aria-hidden />
        {!collapsed && t('about')}
        {collapsed && <span className="sr-only">{t('about')}</span>}
      </Link>
      {!collapsed && (
        <p className="px-3 pt-2 font-mono text-[11px] text-muted-foreground">
          北斗 {APP_VERSION}
        </p>
      )}
    </div>
  );
};

const NavLinks = ({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) => {
  const { t } = useTranslation('nav');
  const location = useLocation();
  const { selectedBankId } = useBanks();
  const currentView: BankView | null = viewOfLocation(
    location.pathname,
    location.search,
  );

  return (
    <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3" aria-label={t('mainNav')}>
      {NAV_GROUPS.map((group) => (
        <div key={group.labelKey} className="flex flex-col gap-1">
          {!collapsed && (
            <span className="px-2 pb-1 text-xs font-medium text-muted-foreground">
              {t(group.labelKey)}
            </span>
          )}
          {group.items.map((item) => {
            const Icon = ICONS[item.icon];
            // 库内视图：有当前库就直达 /banks/:id?view=…；还没库时落到老路径（由它兜底跳总览）
            const href: string = item.view
              ? selectedBankId
                ? hrefForBankView(selectedBankId, item.view)
                : BANK_VIEW_PATHS[item.view]
              : (item.to ?? '/');
            const isActive: boolean = item.view
              ? currentView === item.view
              : location.pathname === item.to;
            return (
              <Link
                key={item.labelKey}
                to={href}
                onClick={onNavigate}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-2.5 rounded-2xl px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? 'bg-accent font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                } ${collapsed ? 'justify-center' : ''}`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                {!collapsed && t(item.labelKey)}
                {collapsed && <span className="sr-only">{t(item.labelKey)}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
};

const Layout = () => {
  const { t } = useTranslation('nav');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <BankProvider>
      <div
        className="relative flex h-screen flex-col overflow-hidden bg-background bg-no-repeat text-foreground"
        style={{ backgroundImage: 'var(--bd-sky)' }}
      >
        {/* 全站星野背景层：铺满视口、内容之下，network 模式按邻近动态连线
            （v1.72.0 引入，v1.78.1 曾移除，v1.78.2 应所有者要求恢复） */}
        <div className="pointer-events-none absolute inset-0 z-0">
          <AppBackdrop stars={110} drift={0.05} links network reportQuality />
        </div>
        <header className="relative z-10 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4">
          <div className="flex items-center gap-3">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('openNav')}>
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-64 p-0">
                <SheetHeader className="border-b px-4 py-3">
                  <SheetTitle className="font-mono text-sm">北斗</SheetTitle>
                </SheetHeader>
                <NavLinks onNavigate={() => setMobileOpen(false)} />
                <MotionEntry onNavigate={() => setMobileOpen(false)} />
                <LanguageEntry onNavigate={() => setMobileOpen(false)} />
                <AboutEntry onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>
            <BrandIcon size={20} className="text-primary" />
            <span className="text-sm font-medium tracking-tight">北斗</span>
            <span className="hidden font-mono text-[11px] text-muted-foreground md:inline">
              BEIDOU MEMORY
            </span>
          </div>
          <BankSelector />
        </header>
        <div className="relative z-10 flex min-h-0 flex-1">
          <aside
            className={`relative hidden shrink-0 border-r lg:flex lg:flex-col ${collapsed ? 'w-16' : 'w-60'}`}
          >
            <div className="relative z-10 flex h-12 items-center justify-end border-b px-2">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => setCollapsed((v) => !v)}
                aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
              >
                {collapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </Button>
            </div>
            <NavLinks collapsed={collapsed} />
            <MotionEntry collapsed={collapsed} />
            <LanguageEntry collapsed={collapsed} />
            <AboutEntry collapsed={collapsed} />
          </aside>
          <main className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-7xl p-4 sm:p-6">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </BankProvider>
  );
};

export default Layout;

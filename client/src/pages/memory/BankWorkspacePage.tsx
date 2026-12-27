import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Button } from '@client/src/components/ui/button';
import { useBanks } from '@client/src/components/memory/BankContext';
import BankUnavailablePanel, {
  type BankUnavailableKind,
} from '@client/src/components/memory/BankUnavailablePanel';
import { probeBank, type BankProbe } from '@client/src/api/memory/banks';
import {
  DEFAULT_BANK_VIEW,
  bankHref,
  viewOfLocation,
  type BankView,
} from '@client/src/components/memory/bank-views';
import { BANK_GROUPS, type ShellNavItem } from '@client/src/components/shell/shell-nav';

const ViewSkeleton = () => (
  <div className="flex flex-col gap-5">
    <div className="flex items-center gap-3">
      <Skeleton className="h-9 w-9 rounded-xl" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3 w-64" />
      </div>
    </div>
    <Skeleton className="h-40 w-full rounded-3xl" />
    <Skeleton className="h-64 w-full rounded-3xl" />
  </div>
);

const VIEW_PAGES: Record<BankView, LazyExoticComponent<ComponentType>> = {
  home: lazy(() => import('@client/src/pages/v3/BankHomePage')),
  memories: lazy(() => import('@client/src/pages/v3/BankMemoriesPage')),
  'mental-models': lazy(() => import('@client/src/pages/v3/BankMentalModelsPage')),
  entities: lazy(() => import('@client/src/pages/v3/BankEntitiesPage')),
  skills: lazy(() => import('@client/src/pages/v3/BankSkillsPage')),
  canvas: lazy(() => import('@client/src/pages/v3/BankCanvasPage')),
  recall: lazy(() => import('@client/src/pages/v3/BankRecallPage')),
  reflect: lazy(() => import('@client/src/pages/v3/BankReflectPage')),
  consolidation: lazy(() => import('@client/src/pages/v3/BankConsolidationPage')),
  contradictions: lazy(() => import('@client/src/pages/v3/BankContradictionsPage')),
  'entity-merge': lazy(() => import('@client/src/pages/v3/BankEntityMergePage')),
  evolution: lazy(() => import('@client/src/pages/v3/BankEvolutionPage')),
  operations: lazy(() => import('@client/src/pages/v3/BankTasksPage')),
  documents: lazy(() => import('@client/src/pages/v3/BankDocumentsPage')),
  audit: lazy(() => import('@client/src/pages/v3/BankAuditPage')),
  config: lazy(() => import('@client/src/pages/v3/BankConfigPage')),
  profile: lazy(() => import('@client/src/pages/v3/BankProfilePage')),
  danger: lazy(() => import('@client/src/pages/v3/BankDangerPage')),
};

/** 库被删/无权限时面板的判定：先成功过再 404 才算「刚被删除」。 */
function unavailableKindOf(
  probe: BankProbe,
  everReady: boolean,
): BankUnavailableKind {
  if (probe.status === 'not-found') return everReady ? 'deleted' : 'not-found';
  if (probe.status === 'forbidden') return 'forbidden';
  return 'error';
}

/**
 * 库工作区（v1.82.0）：一条路由承载全部库内视图。
 *
 * `/banks/:bankId?view=<一级视图>` —— 库与视图同时存在于 URL，刷新、分享、
 * 前进后退都落在同一屏；视图组件仍按需懒加载，切视图不会把整站打进一个 chunk。
 *
 * 外层还有一层**库探活**（A3）：直接打开不存在/无权访问的库 id 时给说明面板，
 * 而不是白屏或空表；库在浏览过程中被级联删除时，30 秒轮询会拿到 404 并切到
 * 「已被删除」面板，且一进面板就停止轮询（页面自身的查询随子组件卸载一起停）。
 */
const BankWorkspacePage = () => {
  const { t } = useTranslation(['bank', 'shell']);
  const location = useLocation();
  const { banks, loading, routeBankId } = useBanks();
  const view: BankView =
    viewOfLocation(location.pathname, location.search) ?? DEFAULT_BANK_VIEW;

  const probe = useQuery<BankProbe>({
    queryKey: ['bank-probe', routeBankId],
    enabled: Boolean(routeBankId),
    retry: false,
    queryFn: () => probeBank(routeBankId),
    refetchInterval: (query) =>
      query.state.data?.status === 'ok' ? 30_000 : false,
  });

  const everReady = useRef(false);
  useEffect(() => {
    if (probe.data?.status === 'ok') everReady.current = true;
  }, [probe.data]);

  if (!loading && banks.length === 0) {
    return (
      <div
        className="flex flex-col items-start gap-3 rounded-3xl border border-dashed p-10"
        role="status"
      >
        <p className="text-sm text-muted-foreground">{t('noBanksTitle')}</p>
        <Button asChild variant="outline">
          <Link to="/agents">{t('noBanksAction')}</Link>
        </Button>
      </div>
    );
  }

  if (probe.isPending) return <ViewSkeleton />;

  if (!probe.data || probe.data.status !== 'ok') {
    const kind: BankUnavailableKind = probe.data
      ? unavailableKindOf(probe.data, everReady.current)
      : 'error';
    return (
      <BankUnavailablePanel
        kind={kind}
        bankId={routeBankId}
        onRetry={() => void probe.refetch()}
      />
    );
  }

  const View = VIEW_PAGES[view];
  const viewItem: ShellNavItem | undefined = BANK_GROUPS.flatMap(
    (group) => group.items,
  ).find((item: ShellNavItem) => item.view === view);
  const bankName: string =
    banks.find((bank) => bank.id === routeBankId)?.name ?? routeBankId;

  return (
    <>
      <nav
        aria-label={t('breadcrumb.label')}
        className="mb-4 flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Link to="/" className="transition-colors hover:text-foreground">
          {t('breadcrumb.console')}
        </Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <Link
          to={bankHref(routeBankId, 'home')}
          className="max-w-[240px] truncate transition-colors hover:text-foreground"
          title={bankName}
        >
          {bankName}
        </Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span aria-current="page" className="font-medium text-foreground">
          {viewItem ? t(viewItem.labelKey, { ns: 'shell' }) : view}
        </span>
      </nav>
      <Suspense fallback={<ViewSkeleton />}>
        <View />
      </Suspense>
    </>
  );
};

export default BankWorkspacePage;

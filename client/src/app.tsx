import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import './i18n';
import AntdLocale from './i18n/AntdLocale';
import AppFrame from './components/shell/AppFrame';
import UiVersionBanner from './components/UiVersionBanner';
import NotFound from './pages/NotFound/NotFound';
import LegacyBankRedirect from './pages/memory/LegacyBankRedirect';
import { Skeleton } from '@client/src/components/ui/skeleton';
import OverviewPage from './pages/v3/GlobalOverviewPage';
import type { BankView } from './components/memory/bank-views';
import { BANK_VIEW_PATHS } from './components/memory/bank-views';
import { UiVersionProvider, useUiVersion } from '@client/src/platform/ui-version';
import { stripLegacyPrefix } from '@client/src/platform/local/ui-flag';
import { installChunkReloadHandler } from '@client/src/utils/chunk-reload';

// 懒加载 chunk 拉失败（如刚重启时拉 /login 的 chunk）时自动重载一次，
// 否则浏览器会缓存这次失败、用户只能手动刷新。见 utils/chunk-reload.ts
installChunkReloadHandler();

const BankWorkspacePage = lazy(() => import('./pages/memory/BankWorkspacePage'));
const VersionNotesPage = lazy(() => import('./pages/memory/VersionNotesPage'));
const SetupEntryPage = lazy(() => import('./pages/setup/SetupEntryPage'));
const SetupIntroPage = lazy(() => import('./pages/setup/intro/SetupIntroPage'));
const LoginPage = lazy(() => import('./pages/login/LoginPage'));
const AboutPage = lazy(() => import('./pages/about/AboutPage'));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'));
const LegacyLayout = lazy(() => import('./components/Layout'));

const AgentsPage = lazy(() => import('./pages/v3/GlobalAgentsPage'));
const EntitiesPage = lazy(() => import('./pages/v3/GlobalEntitiesPage'));
const GlobalOperationsPage = lazy(() => import('./pages/v3/operations/GlobalOperationsPage'));
const GlobalAuditPage = lazy(() => import('./pages/v3/GlobalAuditPage'));
const GlobalGovernancePage = lazy(() => import('./pages/v3/GlobalGovernancePage'));
const AccessPage = lazy(() => import('./pages/v3/AccessPage'));
const DeployPage = lazy(() => import('./pages/v3/DeployPage'));
const GlobalOpsPage = lazy(() => import('./pages/v3/ops/GlobalOpsPage'));
const StartPage = lazy(() => import('./pages/v3/StartPage'));

const PageFallback = () => (
  <div className="flex flex-col gap-5 p-6 sm:gap-6">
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

const page = (node: ReactNode) => <Suspense fallback={<PageFallback />}>{node}</Suspense>;

/**
 * `/legacy/*`：旧界面的显式入口别名。
 *
 * 标成 v1 并 replace 到去掉前缀的同一路径；路径与查询串原样保留，
 * 分享链接里的 `?view=`、`?page=`、`?q=` 不会在重定向中丢掉。
 */
const LegacyUiRedirect = () => {
  const location = useLocation();
  const { setVersion } = useUiVersion();
  const { legacy, path } = stripLegacyPrefix(location.pathname);

  useEffect(() => {
    if (legacy) setVersion('v1');
  }, [legacy, setVersion]);

  if (!legacy) return <NotFound />;

  return (
    <Navigate
      to={{ pathname: path, search: location.search, hash: location.hash }}
      replace
    />
  );
};

/**
 * 老路径 → 库工作区：`/memories`、`/skill-cards` 等仍可用，
 * 命中后 replace 到 `/banks/:bankId?view=…`，旧书签不 404。
 */
const LEGACY_VIEWS: BankView[] = Object.keys(BANK_VIEW_PATHS) as BankView[];

const ShellFrame = () => {
  const { version } = useUiVersion();
  return version === 'v1' ? page(<LegacyLayout />) : <AppFrame />;
};

const RoutesComponent = () => {
  return (
    <UiVersionProvider>
      <AntdLocale>
        <Routes>
          {/* 向导要能在一个未初始化的部署里独立打开：不套 Layout（避免拉业务接口 503） */}
          <Route path="setup" element={page(<SetupEntryPage />)} />
          <Route path="setup/welcome" element={page(<SetupIntroPage />)} />
          {/* 自部署登录页：向导自动重启后 replace 到这里；不套 Layout（未登录时拉业务接口只会 401/503） */}
          <Route path="login" element={page(<LoginPage />)} />
          {/* 旧界面入口别名：标 v1 后归一到同一路径（保留 query） */}
          <Route path="legacy/*" element={<LegacyUiRedirect />} />
          <Route element={<ShellFrame />}>
            <Route index element={<OverviewPage />} />
            <Route path="start" element={page(<StartPage />)} />
            <Route path="banks/:bankId" element={page(<BankWorkspacePage />)} />
            {LEGACY_VIEWS.map((view: BankView) => (
              <Route
                key={view}
                path={BANK_VIEW_PATHS[view].replace(/^\//, '')}
                element={<LegacyBankRedirect view={view} />}
              />
            ))}
            {/* 全局：资产 */}
            <Route path="agents" element={page(<AgentsPage />)} />
            <Route path="entities" element={page(<EntitiesPage />)} />
            {/* 全局：运行 */}
            <Route path="operations" element={page(<GlobalOperationsPage />)} />
            <Route path="audit" element={page(<GlobalAuditPage />)} />
            {/* 全局：治理 */}
            <Route path="governance" element={page(<GlobalGovernancePage />)} />
            {/* 全局：接入与运维 */}
            <Route path="access" element={page(<AccessPage />)} />
            <Route path="deploy" element={page(<DeployPage />)} />
            <Route path="ops" element={page(<GlobalOpsPage />)} />
            {/* 全局：系统 */}
            <Route path="about" element={page(<AboutPage />)} />
            <Route path="settings" element={page(<SettingsPage />)} />
            <Route path="version-notes" element={page(<VersionNotesPage />)} />
            <Route path="setup/health" element={page(<DeployPage />)} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
        <UiVersionBanner />
      </AntdLocale>
    </UiVersionProvider>
  );
};

export default RoutesComponent;

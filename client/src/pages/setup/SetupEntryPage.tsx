import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { describeApiError, formatApiError } from '@shared/api-error-envelope';
import SetupPage from './SetupPage';
import SetupWizardPage from './wizard/SetupWizardPage';
import { useSetupStatus } from './wizard/use-setup-wizard';
import { shouldPlayIntroInLocation } from './intro/intro-storage';

/**
 * `/setup` 的形态入口（v1.62.0）。
 *
 * 三态分流：
 * - 未初始化 / 配置中 → 安装向导（独立页面，不套控制台 Layout，避免拉业务接口 503）；
 * - 已初始化 → 跳转 `/setup/health` 部署体检（控制台内页面）；
 * - 托管形态（`/api/setup/status` 不存在或回 HTML）→ 直接渲染体检页，由它说明
 *   「托管形态无此功能」。
 */
const SetupEntryPage: React.FC = () => {
  const { t } = useTranslation('system');
  const navigate = useNavigate();
  const location = useLocation();
  const query = useSetupStatus();
  const status = query.data?.available === true ? query.data.status : null;

  useEffect(() => {
    if (status !== null && status.state === 'initialized') {
      navigate('/setup/health', { replace: true });
    }
  }, [status, navigate]);

  if (query.isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-3 w-64" />
        <Skeleton className="h-28 w-full rounded-3xl" />
        <Skeleton className="h-40 w-full rounded-3xl" />
      </div>
    );
  }

  if (query.isError) {
    const error = describeApiError(query.error, t('setupEntry.statusLoadFailed'));
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-6">
        <section className="flex flex-col gap-3 rounded-3xl border border-destructive/40 bg-card p-6">
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            <h1 className="text-base font-medium">
              {t('setupEntry.statusReadFailedTitle')}
            </h1>
          </div>
          <p className="break-words font-mono text-xs text-muted-foreground">
            {formatApiError(error, t('setupEntry.statusLoadFailed'))}
          </p>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
              {query.isFetching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : null}
              {t('common:retry')}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (query.data?.available === false) {
    return <SetupPage />;
  }

  if (status === null) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-40 w-full rounded-3xl" />
      </div>
    );
  }

  if (status.state === 'initialized') {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
        <p className="font-mono text-xs text-muted-foreground">
          {t('setupEntry.redirecting')}
        </p>
        <Skeleton className="h-40 w-full rounded-3xl" />
      </div>
    );
  }

  if (shouldPlayIntroInLocation(location.search)) {
    return (
      <Navigate
        to={{ pathname: '/setup/welcome', search: location.search }}
        replace
      />
    );
  }

  return <SetupWizardPage status={status} />;
};

export default SetupEntryPage;

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  Stethoscope,
  Waypoints,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@client/src/components/ui/button';
import { getLocalSession } from '@client/src/api/auth';
import { hardNavigate } from '@client/src/utils/hard-navigate';
import { loginHref } from '@client/src/utils/login-target';
import type { WizardApplyResult } from '@shared/setup-wizard';
import WizardCelebrate from './WizardCelebrate';
import WizardCopyButton from './WizardCopyButton';
import { useSetupRestartProbe } from './use-setup-restart-probe';

interface WizardDonePanelProps {
  result: WizardApplyResult;
  onReload: () => void;
}

/** 重启后停留一下再跳，让「已自动重启生效」这句先被看到 */
const REDIRECT_DELAY_MS = 1200;

/**
 * 落盘成功后的「待重启 / 正在重启 / 已生效」三态。
 *
 * v1.91.0 起默认由服务端主动退出、容器 restart 策略拉起新进程：普通部署者
 * 不会敲 `docker compose restart app`，所以命令只在自动重启不可用时才露出。
 * 判据是 `GET /api/setup/status` 的 `loadedRev === configRev`（新进程已读到新配置）。
 */
const WizardDonePanel: React.FC<WizardDonePanelProps> = ({ result, onReload }) => {
  const { t } = useTranslation('setupWizard');
  const location = useLocation();
  const phase = useSetupRestartProbe({
    enabled: result.restartRequired,
    configRev: result.configRev,
  });
  const restarted: boolean = phase === 'restarted';
  const needsCommand: boolean = result.autoRestart === false || phase === 'timeout';

  // 重启生效后：有会话就直接进控制台，没有则去登录页（带「初始化已完成」提示）。
  // 不自动替用户登录——第 4 步的口令只应存在于用户手里，不能写进 URL 或 storage。
  // **必须整页导航**（v1.92.1）：SPA 跳转会在刚重启的窗口里拉懒加载 chunk，
  // 失败结果被浏览器缓存后只能人工刷新；重新加载文档才拿得到干净的资源图。
  useEffect(() => {
    if (!restarted) return undefined;
    let cancelled = false;
    const timer: number = window.setTimeout((): void => {
      void (async (): Promise<void> => {
        const session = await getLocalSession();
        if (cancelled) return;
        if (session !== null && session.loggedIn) {
          hardNavigate('/');
          return;
        }
        hardNavigate(
          loginHref({
            setupDone: true,
            next: '/',
            carrySearch: location.search,
          }),
        );
      })();
    }, REDIRECT_DELAY_MS);
    return (): void => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [restarted, location.search]);

  const title: string = restarted
    ? t('done.titleRestarted')
    : needsCommand
      ? t('done.titlePending')
      : t('done.titleRestarting');
  const description: string = restarted
    ? t('done.descRestarted')
    : needsCommand
      ? t('done.descPending')
      : t('done.descRestarting');
  const phaseLabel: string = restarted
    ? t('done.phaseRestarted')
    : phase === 'timeout'
      ? t('done.phaseTimeout')
      : t('done.phaseWaiting');

  return (
    <section className="relative flex flex-col gap-4 overflow-hidden rounded-3xl border border-success/30 bg-success/5 p-6">
      <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2">
        <WizardCelebrate />
      </div>

      <div className="relative flex items-start gap-3">
        {restarted ? (
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
        ) : (
          <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-success" aria-hidden />
        )}
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-medium">{title}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        </div>
      </div>

      <dl className="grid gap-2 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <dt className="font-mono text-xs text-muted-foreground">
            {t('done.savedKeysLabel')}
          </dt>
          <dd className="break-all font-mono text-xs">{result.savedKeys.join(', ')}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="font-mono text-xs text-muted-foreground">configRev</dt>
          <dd className="font-mono text-xs">{result.configRev}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="font-mono text-xs text-muted-foreground">
            {t('done.restartPhaseLabel')}
          </dt>
          <dd className="font-mono text-xs" data-testid="wizard-restart-phase">
            {phaseLabel}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="font-mono text-xs text-muted-foreground">
            {t('done.restartMethodLabel')}
          </dt>
          <dd className="font-mono text-xs">
            {result.autoRestart ? t('done.restartAuto') : t('done.restartManual')}
          </dd>
        </div>
      </dl>

      {needsCommand ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {t('done.manualCommand')}
            </span>
            <WizardCopyButton text={result.restartHint} label={t('common.copyCommand')} />
          </div>
          <pre className="overflow-x-auto font-mono text-xs text-foreground/90">
            {result.restartHint}
          </pre>
        </div>
      ) : null}

      <div className="flex flex-col gap-2" data-testid="wizard-next-steps">
        <p className="text-xs font-medium text-muted-foreground">{t('done.nextSteps')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm">
            <Link to="/">
              <LayoutDashboard className="h-3.5 w-3.5" aria-hidden />
              {t('done.goConsole')}
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/setup/health">
              <Stethoscope className="h-3.5 w-3.5" aria-hidden />
              {t('done.runHealth')}
            </Link>
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link to="/agents">
              <Waypoints className="h-3.5 w-3.5" aria-hidden />
              {t('done.goAccess')}
            </Link>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {restarted ? t('done.noteRestarted') : t('done.notePending')}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onReload}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          {t('done.reload')}
        </Button>
      </div>
    </section>
  );
};

export default WizardDonePanel;

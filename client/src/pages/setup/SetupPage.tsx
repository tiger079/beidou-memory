import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import SplitText from '@client/src/components/SplitText';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  History,
  Loader2,
  RefreshCw,
  ShieldOff,
  Stethoscope,
} from 'lucide-react';
import type {
  SetupFixActionInfo,
  SetupFixJob,
  SetupFixGroupSnapshot,
} from '@client/src/api/deploy-health/types';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Skeleton } from '@client/src/components/ui/skeleton';
import SetupCheckCard, { type GroupChange } from './SetupCheckCard';
import SetupFixConfirmDialog from './SetupFixConfirmDialog';
import SetupFixJobPanel from './SetupFixJobPanel';
import { describeApiError, formatApiError } from '@shared/api-error-envelope';
import { FIX_PHASE_META } from './status-meta';
import { useSetupHealth } from './use-setup-health';
import {
  resolveRunningFixJob,
  useSetupFixJob,
  useSetupFixJobs,
  useStartSetupFix,
} from './use-setup-fix';

const SetupSkeleton = () => (
  <div className="grid gap-4 md:grid-cols-2">
    {Array.from({ length: 6 }).map((_, index) => (
      <div
        key={index}
        className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-5"
      >
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    ))}
  </div>
);

const FixJobSkeleton = () => (
  <div className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-5">
    <Skeleton className="h-3 w-28" />
    <Skeleton className="h-5 w-48" />
    <Skeleton className="h-16 w-full rounded-2xl" />
  </div>
);

const SummaryStrip: React.FC<{
  ok: number;
  warn: number;
  fail: number;
  unknown: number;
  skipped: number;
}> = ({ ok, warn, fail, unknown, skipped }) => {
  const { t } = useTranslation('system');
  const items: { key: string; labelKey: string; value: number; tone: string }[] =
    [
      {
        key: 'ok',
        labelKey: 'setupHealth.summary.ok',
        value: ok,
        tone: 'text-emerald-300',
      },
      {
        key: 'warn',
        labelKey: 'setupHealth.summary.warn',
        value: warn,
        tone: 'text-amber-300',
      },
      {
        key: 'fail',
        labelKey: 'setupHealth.summary.fail',
        value: fail,
        tone: 'text-destructive',
      },
      {
        key: 'unknown',
        labelKey: 'setupHealth.summary.unknown',
        value: unknown,
        tone: 'text-muted-foreground',
      },
      {
        key: 'skipped',
        labelKey: 'setupHealth.summary.skipped',
        value: skipped,
        tone: 'text-muted-foreground',
      },
    ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5" data-ai-section-type="card-stat">
      {items.map((item) => (
        <div
          key={item.key}
          className="flex flex-col gap-1 rounded-3xl border border-border bg-card p-4"
        >
          <span className="font-mono text-xs text-muted-foreground">
            {t(item.labelKey)}
          </span>
          <span className={`font-mono text-2xl font-semibold ${item.tone}`}>
            {item.value}
          </span>
        </div>
      ))}
    </div>
  );
};

/** 顶部总状态：一眼看出「能不能用」，而不是自己数四个数字 */
const OverallVerdict: React.FC<{
  ok: number;
  warn: number;
  fail: number;
  unknown: number;
  skipped: number;
  total: number;
}> = ({ ok, warn, fail, unknown, skipped, total }) => {
  const { t } = useTranslation('system');
  const verdict =
    fail > 0
      ? {
          text: t('setupHealth.verdict.fail', { fail }),
          tone: 'border-destructive/40 bg-destructive/10 text-destructive',
          dot: 'bg-destructive',
        }
      : warn > 0
        ? {
            text: t('setupHealth.verdict.warn', { warn }),
            tone: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
            dot: 'bg-amber-400',
          }
        : unknown > 0
          ? {
              text: t('setupHealth.verdict.unknown', { unknown }),
              tone: 'border-border bg-secondary/40 text-muted-foreground',
              dot: 'bg-muted-foreground',
            }
          : skipped > 0
            ? {
                // 跳过 = 功能未启用，不算异常：单独说明，不并入 ok/total 口径
                text: t('setupHealth.verdict.passedWithSkipped', { ok, skipped }),
                tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
                dot: 'bg-emerald-400',
              }
            : {
                text: t('setupHealth.verdict.passed', { ok, total }),
                tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
                dot: 'bg-emerald-400',
              };
  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-semibold ${verdict.tone}`}
      data-testid="setup-overall-verdict"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${verdict.dot}`} aria-hidden />
      {verdict.text}
    </span>
  );
};

const SetupPage: React.FC = () => {
  const { t } = useTranslation('system');
  const { data, isLoading, isError, error, refetch, isFetching } = useSetupHealth();
  const health = data?.available === true ? data.data : undefined;
  const actions: SetupFixActionInfo[] = health?.guard.actions ?? [];

  const [jobId, setJobId] = useState<string | null>(null);
  const [pending, setPending] = useState<SetupFixActionInfo | null>(null);
  const [recentOpen, setRecentOpen] = useState<boolean>(false);
  const [takeoverJobId, setTakeoverJobId] = useState<string | null>(null);
  const [highlightCleared, setHighlightCleared] = useState<boolean>(true);

  const startMutation = useStartSetupFix();
  const jobQuery = useSetupFixJob(jobId);
  const recentQuery = useSetupFixJobs(health !== undefined);
  const queryClient = useQueryClient();

  const activeJob: SetupFixJob | undefined = jobQuery.data;
  const busy: boolean = startMutation.isPending || activeJob?.phase === 'running';
  const finishedJobId: string | null =
    activeJob !== undefined && activeJob.phase !== 'running'
      ? activeJob.jobId
      : null;

  const startError = startMutation.isError
    ? describeApiError(startMutation.error, t('setupHealth.errors.startFailed'))
    : null;
  const jobError = jobQuery.isError
    ? describeApiError(jobQuery.error, t('setupHealth.errors.jobExpired'))
    : null;

  // 任务收尾后再刷一次体检：before/after 取自任务态，卡片高亮取自这次刷新的结果
  useEffect(() => {
    if (finishedJobId === null) return;
    setHighlightCleared(false);
    void queryClient.invalidateQueries({ queryKey: ['setup', 'health'] });
  }, [finishedJobId, queryClient]);

  // 409 不是错误，是「已经有人在跑」：把那个任务的 jobId 接过来继续轮询
  useEffect(() => {
    if (startError === null || startError.status !== 409) return;
    let cancelled = false;
    void (async (): Promise<void> => {
      const running: SetupFixJob | null = await resolveRunningFixJob(
        startError.jobId,
      ).catch((): null => null);
      if (cancelled || running === null) return;
      setJobId(running.jobId);
      setTakeoverJobId(running.jobId);
    })();
    return () => {
      cancelled = true;
    };
    // startError 按「是否 409 + 其 jobId」判定，避免对象身份变化重复触发
  }, [startError?.status, startError?.jobId]);

  const changes: Map<string, GroupChange> = useMemo(() => {
    const map = new Map<string, GroupChange>();
    if (
      activeJob === undefined ||
      activeJob.phase === 'running' ||
      activeJob.after === null
    ) {
      return map;
    }
    const afterById = new Map<string, SetupFixGroupSnapshot>(
      activeJob.after.map((snapshot: SetupFixGroupSnapshot) => [
        snapshot.id,
        snapshot,
      ]),
    );
    for (const before of activeJob.before) {
      const after = afterById.get(before.id);
      if (after === undefined || after.status === before.status) continue;
      map.set(before.id, {
        before: before.status,
        after: after.status,
        headlineBefore: before.headline,
        headlineAfter: after.headline,
      });
    }
    return map;
  }, [activeJob]);

  const labelOf = useCallback(
    (actionId: string): string =>
      actions.find((action: SetupFixActionInfo) => action.id === actionId)?.label ??
      actionId,
    [actions],
  );

  const beginFix = (info: SetupFixActionInfo, confirm?: string): void => {
    setJobId(null);
    setTakeoverJobId(null);
    setHighlightCleared(true);
    startMutation.mutate(
      confirm === undefined
        ? { action: info.id }
        : { action: info.id, confirm },
      {
        onSuccess: (job: SetupFixJob) => setJobId(job.jobId),
      },
    );
  };

  const handleFix = (info: SetupFixActionInfo): void => {
    if (busy) return;
    if (info.destructive) {
      setPending(info);
      return;
    }
    beginFix(info);
  };

  const handleConfirm = (): void => {
    if (pending === null) return;
    const action: SetupFixActionInfo = pending;
    setPending(null);
    // confirm 与动作 id 同源：服务端要求 confirm === action
    beginFix(action, action.id);
  };

  /** 「重新体检」必须真发请求：清掉上一次修复的高亮，再走 refetch */
  const handleRefetch = (): void => {
    setHighlightCleared(true);
    void refetch();
  };

  const handleSelectJob = (job: SetupFixJob): void => {
    setTakeoverJobId(null);
    setHighlightCleared(job.phase === 'running');
    setJobId(job.jobId);
    setRecentOpen(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-6 sm:gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-card">
            <Stethoscope className="h-4 w-4 text-primary" aria-hidden />
          </span>
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold tracking-tight">
              <SplitText text={t('setupHealth.title')} />
            </h1>
            <p
              className="bd-reveal font-mono text-xs text-muted-foreground"
              style={{ '--bd-d': '120ms' } as React.CSSProperties}
            >
              GET /api/setup/health · {t('setupHealth.subtitle')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {health !== undefined && (
            <>
              <OverallVerdict {...health.summary} total={health.groups.length} />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setRecentOpen(true);
                  void recentQuery.refetch();
                }}
              >
                <History className="h-3.5 w-3.5" aria-hidden />
                {t('setupHealth.recentJobs')}
              </Button>
            </>
          )}
          {data?.available !== false && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefetch}
              disabled={isFetching}
              aria-label={t('setupHealth.recheck')}
            >
              {isFetching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              )}
              {isFetching ? t('setupHealth.checking') : t('setupHealth.recheck')}
            </Button>
          )}
        </div>
      </header>

      {isFetching && !isLoading && health !== undefined && (
        <p className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          {t('setupHealth.rechecking')}
        </p>
      )}

      {isLoading && <SetupSkeleton />}

      {!isLoading && isError && (
        <section className="flex flex-col gap-3 rounded-3xl border border-destructive/40 bg-card p-6">
          <h2 className="text-base font-medium text-destructive">
            {t('setupHealth.loadFailedTitle')}
          </h2>
          <p className="break-words font-mono text-xs text-muted-foreground">
            {formatApiError(
              describeApiError(error, t('setupHealth.loadFailedFallback')),
              t('setupHealth.loadFailedFallback'),
            )}
          </p>
          <div>
            <Button variant="outline" size="sm" onClick={handleRefetch}>
              {t('setupHealth.retry')}
            </Button>
          </div>
        </section>
      )}

      {!isLoading && data?.available === false && (
        <section className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-6">
          <div className="flex items-center gap-2">
            <ShieldOff className="h-4 w-4 text-muted-foreground" aria-hidden />
            <h2 className="text-base font-medium">{t('setupHosted.title')}</h2>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('setupHosted.body')}
          </p>
        </section>
      )}

      {health && (
        <div className="flex flex-col gap-5 sm:gap-6">
          <SummaryStrip {...health.summary} />

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
            <span>
              {t('setupHealth.meta.authLabel')}
              {health.guard.authMode === 'session'
                ? t('setupHealth.meta.authSession')
                : t('setupHealth.meta.authHeader')}
            </span>
            <span>
              {t('setupHealth.meta.tokenLabel')}
              {health.guard.tokenRequired
                ? t('setupHealth.meta.tokenConfigured')
                : t('setupHealth.meta.tokenMissing')}
            </span>
            <span>
              {t('setupHealth.meta.explainTimeout', {
                ms: health.guard.explainTimeoutMs,
              })}
            </span>
            <span>
              {t('setupHealth.meta.generatedAt', { at: health.generatedAt })}
            </span>
          </div>

          {takeoverJobId !== null && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 font-mono text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              {t('setupHealth.takeover', { jobId: takeoverJobId })}
            </p>
          )}

          {startError !== null && startError.status !== 409 && (
            <p className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span className="break-words">
                {formatApiError(startError, t('setupHealth.errors.startFailed'))}
              </span>
            </p>
          )}

          {startError !== null && startError.status === 409 && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 font-mono text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              {t('setupHealth.conflict', {
                message: startError.message,
                code: startError.code,
                jobPart:
                  startError.jobId !== null
                    ? t('setupHealth.conflictJobPart', {
                        jobId: startError.jobId,
                      })
                    : '',
              })}
            </p>
          )}

          {jobError !== null && (
            <p className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span className="break-words">
                {formatApiError(jobError, t('setupHealth.errors.jobExpired'))}
              </span>
            </p>
          )}

          {jobId !== null && jobQuery.isLoading && <FixJobSkeleton />}

          {jobId !== null && activeJob !== undefined && (
            <SetupFixJobPanel job={activeJob} actions={actions} />
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {health.groups.map((group, index) => (
              <SetupCheckCard
                key={group.id}
                group={group}
                index={index}
                actions={actions}
                onFix={handleFix}
                busy={busy}
                change={highlightCleared ? null : (changes.get(group.id) ?? null)}
              />
            ))}
          </div>
        </div>
      )}

      <SetupFixConfirmDialog
        action={pending}
        busy={startMutation.isPending}
        onCancel={() => setPending(null)}
        onConfirm={handleConfirm}
      />

      {health !== undefined && (
        <Dialog open={recentOpen} onOpenChange={setRecentOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="text-base font-medium">
                {t('setupHealth.recent.title')}
              </DialogTitle>
              <DialogDescription className="font-mono text-xs">
                GET /api/setup/fix?limit=10 · {t('setupHealth.recent.descSuffix')}
              </DialogDescription>
            </DialogHeader>

            {recentQuery.isLoading && (
              <div className="flex flex-col gap-2">
                {Array.from({ length: 3 }).map((_, index) => (
                  <Skeleton key={index} className="h-9 w-full rounded-2xl" />
                ))}
              </div>
            )}

            {recentQuery.isError && (
              <p className="break-words text-sm text-destructive">
                {formatApiError(
                  describeApiError(recentQuery.error, t('setupHealth.errors.recentFailed')),
                  t('setupHealth.errors.recentFailed'),
                )}
              </p>
            )}

            {recentQuery.data !== undefined && recentQuery.data.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('setupHealth.recent.empty')}</p>
            )}

            {recentQuery.data !== undefined && recentQuery.data.length > 0 && (
              <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
                {recentQuery.data.map((item: SetupFixJob) => (
                  <Button
                    key={item.jobId}
                    variant="outline"
                    className="w-full justify-start gap-2 px-3"
                    onClick={() => handleSelectJob(item)}
                  >
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-xs ${FIX_PHASE_META[item.phase].badge}`}
                    >
                      {t(FIX_PHASE_META[item.phase].labelKey)}
                    </span>
                    <span className="truncate text-sm">{labelOf(item.action)}</span>
                    <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                      {item.jobId.slice(0, 8)}
                    </span>
                  </Button>
                ))}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default SetupPage;

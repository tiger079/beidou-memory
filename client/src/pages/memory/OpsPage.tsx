import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Activity, Layers, RotateCcw } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type {
  BankUsage,
  MetricPhase,
  MetricsPhaseRow,
  MetricsOverview,
  OpsOverview,
  RetainQueueHealth,
} from '@shared/api.interface';
import { Table, TableColumnsType } from '@client/src/platform/table';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import StatCard from '@client/src/components/memory/StatCard';
import LinkStatsPanel from '@client/src/components/memory/LinkStatsPanel';
import LinkBuildRunsPanel from '@client/src/components/memory/LinkBuildRunsPanel';
import GovernanceOpsPanel from '@client/src/components/memory/GovernanceOpsPanel';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Label } from '@client/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Tabs, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import { getMetricsOverview, getOpsOverview } from '@client/src/api/memory/console';
import { logger } from '@client/src/platform/logger';

const buildVolumeColumns = (t: TFunction): TableColumnsType<BankUsage> => [
  {
    title: t('volumeColumns.bank'),
    dataIndex: 'bankName',
    key: 'bankName',
    fixed: 'left',
    width: 180,
    render: (v: string) => <span className="font-medium">{v}</span>,
  },
  {
    title: t('volumeColumns.agent'),
    dataIndex: 'agentName',
    key: 'agentName',
    width: 160,
    render: (v: string | null) => v ?? '-',
  },
  {
    title: t('volumeColumns.facts'),
    dataIndex: 'facts',
    key: 'facts',
    width: 110,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('volumeColumns.experiences'),
    dataIndex: 'experiences',
    key: 'experiences',
    width: 100,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('volumeColumns.observations'),
    dataIndex: 'observations',
    key: 'observations',
    width: 100,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('volumeColumns.mentalModels'),
    dataIndex: 'mentalModels',
    key: 'mentalModels',
    width: 110,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('volumeColumns.entities'),
    dataIndex: 'entities',
    key: 'entities',
    width: 90,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('volumeColumns.audits'),
    dataIndex: 'auditCount',
    key: 'auditCount',
    width: 100,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('volumeColumns.lastWrite'),
    dataIndex: 'lastWriteAt',
    key: 'lastWriteAt',
    width: 160,
    render: (v: string | null) =>
      v ? <span className="font-mono">{formatDateTime(v)}</span> : '-',
  },
];

const buildMetricsColumns = (t: TFunction): TableColumnsType<MetricsPhaseRow> => [
  {
    title: t('metricsColumns.phase'),
    dataIndex: 'phase',
    key: 'phase',
    fixed: 'left',
    width: 150,
    render: (v: MetricPhase) => (
      <span className="text-sm">{t(`phase.${v}`, { defaultValue: v })}</span>
    ),
  },
  {
    title: t('metricsColumns.calls'),
    dataIndex: 'calls',
    key: 'calls',
    width: 110,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('metricsColumns.promptTokens'),
    dataIndex: 'promptTokens',
    key: 'promptTokens',
    width: 150,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v.toLocaleString()}</span>,
  },
  {
    title: t('metricsColumns.completionTokens'),
    dataIndex: 'completionTokens',
    key: 'completionTokens',
    width: 170,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v.toLocaleString()}</span>,
  },
  {
    title: t('metricsColumns.duration'),
    dataIndex: 'p95DurationMs',
    key: 'p95DurationMs',
    width: 170,
    align: 'right',
    render: (_v: number, row: MetricsPhaseRow) => (
      <div className="flex flex-col items-end gap-0.5">
        <span className="font-mono text-sm">p95 {formatMs(row?.p95DurationMs)}</span>
        <span className="font-mono text-xs text-muted-foreground">
          {t('metricsColumns.avgDuration', { value: formatMs(row?.avgDurationMs) })}
        </span>
      </div>
    ),
  },
  {
    title: t('metricsColumns.rateLimited'),
    dataIndex: 'rateLimited',
    key: 'rateLimited',
    width: 150,
    align: 'right',
    render: (v: number) =>
      typeof v === 'number' && v > 0 ? (
        <Badge
          variant="outline"
          className="border-warning/40 bg-warning/10 font-mono text-xs text-warning"
          title={t('metricsColumns.rateLimitedTitle')}
        >
          {t('metricsColumns.rateLimitedBadge', { count: v })}
        </Badge>
      ) : (
        <span className="font-mono text-xs text-muted-foreground">—</span>
      ),
  },
  {
    title: t('metricsColumns.failures'),
    dataIndex: 'failures',
    key: 'failures',
    width: 90,
    align: 'right',
    render: (v: number) =>
      v > 0 ? (
        <span className="font-mono text-red-400">{v}</span>
      ) : (
        <span className="font-mono">{v}</span>
      ),
  },
];

const DAYS_OPTIONS: { value: string; labelKey: string }[] = [
  { value: '7', labelKey: 'days.d7' },
  { value: '30', labelKey: 'days.d30' },
  { value: '90', labelKey: 'days.d90' },
];

/** 毫秒 → 展示文案；旧缓存缺字段时回退占位符，避免 undefined 崩掉 */
function formatMs(value?: number): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${Math.round(value)} ms`
    : '—';
}

/** 毫秒 → 「N 分 M 秒」（不足 1 分钟只显示秒） */
function formatDuration(t: TFunction, ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return t('duration.zero');
  const totalSeconds: number = Math.round(ms / 1000);
  if (totalSeconds < 60) return t('duration.seconds', { count: totalSeconds });
  const minutes: number = Math.floor(totalSeconds / 60);
  const seconds: number = totalSeconds % 60;
  return t('duration.minutes', { minutes, seconds });
}

/** 计数安全取值（旧缓存可能没有新字段） */
function safeCount(value?: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

interface RetainQueuePanelProps {
  queue: RetainQueueHealth;
}

const RetainQueuePanel = ({ queue }: RetainQueuePanelProps) => {
  const { t } = useTranslation('ops');
  const inflight: number = safeCount(queue.inflight);
  const stale: number = safeCount(queue.stale);
  const idle: boolean = inflight === 0;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Layers className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <h2 className="text-base font-medium">{t('retainQueue.title')}</h2>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {t('retainQueue.subtitle')}
          </span>
        </div>
        {stale > 0 ? (
          <Badge
            variant="outline"
            className="border-warning/40 bg-warning/10 font-mono text-xs text-warning"
          >
            {t('retainQueue.staleBadge', { count: stale })}
          </Badge>
        ) : (
          <Badge variant="secondary" className="font-mono text-xs">
            {idle ? t('retainQueue.idleBadge') : t('retainQueue.healthyBadge')}
          </Badge>
        )}
      </div>

      {stale > 0 && (
        <div
          role="alert"
          className="flex flex-col gap-1 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3"
        >
          <p className="text-sm font-medium text-warning">
            {t('retainQueue.staleAlert', { count: stale })}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('retainQueue.staleHint')}
          </p>
        </div>
      )}

      {idle ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">
            {t('retainQueue.empty')}
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            {t('retainQueue.emptyMono')}
          </p>
        </div>
      ) : (
        <div
          data-ai-section-type="card-stat"
          className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4"
        >
          <StatCard
            label={t('retainQueue.inflightLabel')}
            value={inflight}
            hint={t('retainQueue.inflightHint')}
          />
          <StatCard
            label={t('retainQueue.processingLabel')}
            value={safeCount(queue.processing)}
            hint={t('retainQueue.processingHint')}
          />
          <StatCard
            label={t('retainQueue.extractingLabel')}
            value={safeCount(queue.extracting)}
            hint={t('retainQueue.extractingHint')}
          />
          <StatCard
            label={t('retainQueue.oldestLabel')}
            value={formatDuration(t, queue.oldestAgeMs)}
            hint={t('retainQueue.oldestHint')}
          />
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {t('retainQueue.footnote')}
      </p>
    </section>
  );
};

const OpsPage = () => {
  const { t } = useTranslation('ops');
  const { selectedBankId } = useBanks();
  const [view, setView] = useState<'volume' | 'metrics'>('volume');
  const [runsPage, setRunsPage] = useState(1);
  const [days, setDays] = useState('7');
  const columns: TableColumnsType<BankUsage> = useMemo(() => buildVolumeColumns(t), [t]);
  const metricsColumns: TableColumnsType<MetricsPhaseRow> = useMemo(
    () => buildMetricsColumns(t),
    [t],
  );

  // 库切换：重置构建记录页码，避免沿用旧库页码导致空结果
  useEffect(() => {
    setRunsPage(1);
  }, [selectedBankId]);

  const overviewQuery = useQuery<OpsOverview>({
    // getOpsOverview() 为全局接口（无 bankId 入参），切库不应重拉同一份数据
    queryKey: ['memory', 'ops-overview'],
    queryFn: async (): Promise<OpsOverview> => {
      try {
        return await getOpsOverview();
      } catch (err) {
        logger.error('加载体量巡检失败', err);
        throw err;
      }
    },
  });

  const metricsQuery = useQuery<MetricsOverview>({
    queryKey: ['memory', 'ops-metrics', selectedBankId, days],
    enabled: view === 'metrics',
    queryFn: async (): Promise<MetricsOverview> => {
      try {
        return await getMetricsOverview(Number(days));
      } catch (err) {
        logger.error('加载计量概览失败', err);
        throw err;
      }
    },
  });

  const data: OpsOverview | null = overviewQuery.data ?? null;
  const loading = overviewQuery.isFetching;
  const error: string | null = overviewQuery.isError
    ? getErrorMessage(overviewQuery.error, t('volumeLoadFailed'))
    : null;

  const metrics: MetricsOverview | null = metricsQuery.data ?? null;
  const metricsLoading = metricsQuery.isFetching;
  const metricsError: string | null = metricsQuery.isError
    ? getErrorMessage(metricsQuery.error, t('metricsLoadFailed'))
    : null;

  /** threshold_skipped 只进顶部统计卡，不进 phase 明细表 */
  const phaseRows: MetricsPhaseRow[] =
    metrics?.phases.filter((row: MetricsPhaseRow) => row.phase !== 'threshold_skipped') ?? [];

  /** 旧缓存可能没有 retainQueue 字段，按缺失降级展示 */
  const retainQueue: RetainQueueHealth | undefined = metrics?.retainQueue;

  const retryButton = (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        if (view === 'metrics') void metricsQuery.refetch();
        else void overviewQuery.refetch();
      }}
      disabled={view === 'metrics' ? metricsLoading : loading}
    >
      <RotateCcw aria-hidden />
      {t('common:retry')}
    </Button>
  );

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Activity}
      actions={retryButton}
    >
      <Tabs
        value={view}
        onValueChange={(v: string) => {
          if (v === 'volume' || v === 'metrics') setView(v);
        }}
      >
        <TabsList>
          <TabsTrigger value="volume">{t('tabs.volume')}</TabsTrigger>
          <TabsTrigger value="metrics">{t('tabs.metrics')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {view === 'volume' ? (
        loading && !data ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((i: number) => (
              <Card key={i} className="rounded-3xl">
                <CardContent className="flex flex-col gap-2 p-6">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-9 w-14" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : error && !data ? (
          <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed p-10 text-center">
            <p className="text-sm text-muted-foreground">{error}</p>
            {retryButton}
          </div>
        ) : data ? (
          <>
            <div
              data-ai-section-type="card-stat"
              className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6"
            >
              <StatCard label={t('volumeStats.banks')} value={data.totals.banks} />
              <StatCard label={t('volumeStats.facts')} value={data.totals.facts} />
              <StatCard label={t('volumeStats.experiences')} value={data.totals.experiences} />
              <StatCard label={t('volumeStats.observations')} value={data.totals.observations} />
              <StatCard label={t('volumeStats.entities')} value={data.totals.entities} />
              <StatCard label={t('volumeStats.audits')} value={data.totals.audits} />
            </div>

            <GovernanceOpsPanel />

            {data.skillAutogen === undefined ? null : (
              <Card className="rounded-3xl">
                <CardContent className="space-y-4 p-6">
                  <div className="space-y-1">
                    <h3 className="text-base font-medium">{t('skillAutogen.title')}</h3>
                    <p className="font-mono text-xs text-muted-foreground">
                      {t('skillAutogen.hint')}
                    </p>
                  </div>
                  <div
                    data-ai-section-type="card-stat"
                    className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6"
                  >
                    <StatCard
                      label={t('skillAutogen.candidatesPending')}
                      value={data.skillAutogen.candidatesPending}
                    />
                    <StatCard
                      label={t('skillAutogen.candidatesTotal')}
                      value={data.skillAutogen.candidatesTotal}
                    />
                    <StatCard label={t('skillAutogen.accepted')} value={data.skillAutogen.acceptedTotal} />
                    <StatCard label={t('skillAutogen.rejected')} value={data.skillAutogen.rejectedTotal} />
                    <StatCard
                      label={t('skillAutogen.verifyFailed')}
                      value={data.skillAutogen.verifyFailedTotal}
                    />
                    <StatCard
                      label={t('skillAutogen.episodesUnprocessed')}
                      value={data.skillAutogen.episodesUnprocessed}
                    />
                  </div>
                </CardContent>
              </Card>
            )}

            <LinkStatsPanel />

            <LinkBuildRunsPanel page={runsPage} onPageChange={setRunsPage} />

            {data.banks.length === 0 ? (
              <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                {t('noBanks')}
              </div>
            ) : (
              <Card className="rounded-3xl">
                <CardContent className="p-6">
                  <Table
                    columns={columns}
                    dataSource={data.banks}
                    rowKey="bankId"
                    loading={loading}
                    scroll={{ x: 1000, y: 500 }}
                    pagination={false}
                  />
                </CardContent>
              </Card>
            )}
          </>
        ) : null
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {t('metricsIntro')}
            </p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="metrics-days">{t('windowLabel')}</Label>
              <Select
                value={days}
                onValueChange={(v: string) => setDays(v)}
                disabled={metricsLoading}
              >
                <SelectTrigger id="metrics-days" className="w-32">
                  <SelectValue placeholder={t('days.d7')} />
                </SelectTrigger>
                <SelectContent>
                  {DAYS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {metricsLoading && !metrics ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
              {[0, 1, 2, 3, 4].map((i: number) => (
                <Card key={i} className="rounded-3xl">
                  <CardContent className="flex flex-col gap-2 p-6">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-9 w-16" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : metricsError && !metrics ? (
            <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed p-10 text-center">
              <p className="text-sm text-muted-foreground">{metricsError}</p>
              {retryButton}
            </div>
          ) : metrics ? (
            <>
              <div
                data-ai-section-type="card-stat"
                className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5"
              >
                <StatCard label={t('metricsStats.calls')} value={metrics.totals.calls} />
                <StatCard
                  label={t('metricsStats.promptTokens')}
                  value={metrics.totals.promptTokens.toLocaleString()}
                />
                <StatCard
                  label={t('metricsStats.completionTokens')}
                  value={metrics.totals.completionTokens.toLocaleString()}
                />
                <StatCard
                  label={t('metricsStats.thresholdSkipped')}
                  value={metrics.totals.thresholdSkipped}
                  hint={t('metricsStats.thresholdSkippedHint')}
                />
                <StatCard
                  label={t('metricsStats.recallAvg')}
                  value={formatMs(metrics.avgRecallMs)}
                  hint={t('metricsStats.recallAvgHint', { count: metrics.recalls })}
                />
                <StatCard
                  label={t('metricsStats.recallP50')}
                  value={formatMs(metrics.p50RecallMs)}
                  hint={t('metricsStats.recallP50Hint')}
                />
                <StatCard
                  label={t('metricsStats.recallP95')}
                  value={formatMs(metrics.p95RecallMs)}
                  hint={t('metricsStats.recallP95Hint')}
                />
              </div>

              {retainQueue ? (
                <RetainQueuePanel queue={retainQueue} />
              ) : (
                <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                  {t('queueMissing')}
                </div>
              )}

              <div
                data-ai-section-type="card-stat"
                className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5"
              >
                <StatCard
                  label={t('skillTrials.weekTrials')}
                  value={metrics.skillTrials.weekTrials}
                  hint={t('skillTrials.weekTrialsHint')}
                />
                <StatCard
                  label={t('skillTrials.totalAttempts')}
                  value={metrics.skillTrials.totalAttempts}
                />
                <StatCard
                  label={t('skillTrials.totalPasses')}
                  value={metrics.skillTrials.totalPasses}
                />
                <StatCard
                  label={t('skillTrials.cardStatus')}
                  value={`${metrics.skillTrials.statusCounts.candidate} / ${metrics.skillTrials.statusCounts.active}`}
                />
                <StatCard
                  label={t('skillTrials.archivedCards')}
                  value={metrics.skillTrials.statusCounts.archived}
                />
              </div>

              <div
                data-ai-section-type="card-stat"
                className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5"
              >
                <StatCard
                  label={t('contradictions.pending')}
                  value={metrics.contradiction.pending}
                  hint={t('contradictions.pendingHint')}
                />
                <StatCard
                  label={t('contradictions.weekFound')}
                  value={metrics.contradiction.weekFound}
                />
                <StatCard
                  label={t('contradictions.resolved')}
                  value={metrics.contradiction.resolved}
                  hint={t('contradictions.resolvedHint')}
                />
              </div>

              <Card className="rounded-3xl">
                <CardContent className="p-6">
                  <Table
                    columns={metricsColumns}
                    dataSource={phaseRows}
                    rowKey="phase"
                    loading={metricsLoading}
                    scroll={{ x: 1140, y: 460 }}
                    locale={{
                      emptyText: (
                        <span className="text-sm text-muted-foreground">
                          {t('metricsEmpty')}
                        </span>
                      ),
                    }}
                    pagination={false}
                  />
                </CardContent>
              </Card>
            </>
          ) : null}
        </>
      )}
    </PageShell>
  );
};

export default OpsPage;

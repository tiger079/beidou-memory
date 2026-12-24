import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import dayjs from 'dayjs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type {
  LinkBuildMode,
  LinkBuildResponse,
  LinkBuildRun,
  LinkBuildSwitches,
  PageResult,
} from '@shared/api.interface';
import { Table, TableColumnsType } from '@client/src/platform/table';
import { useBanks } from '@client/src/components/memory/BankContext';
import DangerAction from '@client/src/components/memory/DangerAction';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { buildLinks, listLinkBuildRuns } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';

const RUNS_PAGE_SIZE = 8;

/** 耗时只复用 ops 命名空间已有的 duration.* 文案，不在 tsx 里拼单位 */
const durationText = (t: TFunction, ms: number | null): string => {
  if (ms === null) return t('runs.durationUnknown');
  const totalSeconds: number = Math.round(ms / 1000);
  if (totalSeconds < 60) return t('duration.seconds', { count: totalSeconds });
  const minutes: number = Math.floor(totalSeconds / 60);
  return t('duration.minutes', { minutes, seconds: totalSeconds % 60 });
};

const switchesText = (s: LinkBuildSwitches | null, t: TFunction): string =>
  s
    ? t('runs.switches', {
        graph: s.recallGraphEnabled ? t('runs.on') : t('runs.off'),
        incremental: s.linkIncrementalOnRetain ? t('runs.on') : t('runs.off'),
        threshold: s.linkSemanticThreshold ?? t('runs.thresholdUnmeasured'),
      })
    : t('runs.noSwitches');

const buildColumns = (t: TFunction): TableColumnsType<LinkBuildRun> => [
  {
    title: t('runs.columns.bank'),
    dataIndex: 'bankName',
    key: 'bankName',
    width: 160,
    render: (v: string) => (
      <span className="block truncate text-sm" title={v}>
        {v || '-'}
      </span>
    ),
  },
  {
    title: t('runs.columns.mode'),
    dataIndex: 'mode',
    key: 'mode',
    width: 80,
    render: (v: LinkBuildRun['mode'], row: LinkBuildRun) => (
      <Badge
        variant={v === 'full' ? 'destructive' : 'secondary'}
        title={switchesText(row.switches, t)}
      >
        {t(`mode.${v}`)}
      </Badge>
    ),
  },
  {
    title: t('runs.columns.family'),
    dataIndex: 'family',
    key: 'family',
    width: 110,
    render: (v: LinkBuildRun['family']) => (
      <span className="text-sm">{t(`family.${v}`)}</span>
    ),
  },
  {
    title: t('runs.columns.status'),
    dataIndex: 'status',
    key: 'status',
    width: 90,
    render: (v: LinkBuildRun['status']) => (
      <Badge variant={v === 'failed' ? 'destructive' : v === 'ok' ? 'default' : 'secondary'}>
        {t(`runStatus.${v}`)}
      </Badge>
    ),
  },
  {
    title: t('runs.columns.edges'),
    dataIndex: 'edges',
    key: 'edges',
    width: 110,
    align: 'right',
    render: (v: number) => <span className="font-mono">{v}</span>,
  },
  {
    title: t('runs.columns.startedAt'),
    dataIndex: 'startedAt',
    key: 'startedAt',
    width: 150,
    render: (v: string) => (
      <span className="font-mono text-xs">{dayjs(v).format('MM-DD HH:mm:ss')}</span>
    ),
  },
  {
    title: t('runs.columns.finishedAt'),
    dataIndex: 'finishedAt',
    key: 'finishedAt',
    width: 150,
    render: (v: string | null) =>
      v ? (
        <span className="font-mono text-xs">{dayjs(v).format('MM-DD HH:mm:ss')}</span>
      ) : (
        '-'
      ),
  },
  {
    title: t('runs.columns.error'),
    dataIndex: 'error',
    key: 'error',
    render: (v: string | null) =>
      v ? (
        <span className="break-words text-xs text-red-400">{v}</span>
      ) : (
        <span className="text-xs text-muted-foreground">-</span>
      ),
  },
];

interface LinkBuildRunsPanelProps {
  page: number;
  onPageChange: (page: number) => void;
}

const LinkBuildRunsPanel = ({ page, onPageChange }: LinkBuildRunsPanelProps) => {
  const { t } = useTranslation('ops');
  const { selectedBankId } = useBanks();
  const queryClient = useQueryClient();
  const columns: TableColumnsType<LinkBuildRun> = useMemo(() => buildColumns(t), [t]);

  const buildMutation = useMutation({
    mutationFn: (mode: LinkBuildMode): Promise<LinkBuildResponse> =>
      buildLinks({
        bankId: selectedBankId,
        mode,
        confirmFull: mode === 'full',
      }),
    retry: false,
    onSuccess: (res: LinkBuildResponse) => {
      if (res.accepted) {
        toast.success(
          t('runs.accepted', {
            mode: t(`mode.${res.mode}`),
            count: res.requestedFamilies.length,
          }),
        );
      } else {
        toast.warning(t('runs.busy'));
      }
      void queryClient.invalidateQueries({ queryKey: ['memory', 'link-build-runs'] });
      void queryClient.invalidateQueries({ queryKey: ['memory', 'link-stats'] });
    },
    onError: (err: unknown) => {
      toast.error(getErrorMessage(err, t('runs.buildFailed')));
    },
  });

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery<PageResult<LinkBuildRun>>({
    queryKey: ['memory', 'link-build-runs', selectedBankId, page],
    enabled: Boolean(selectedBankId),
    queryFn: () =>
      listLinkBuildRuns({ bankId: selectedBankId, page, pageSize: RUNS_PAGE_SIZE }),
  });

  const rows: LinkBuildRun[] = useMemo(() => data?.items ?? [], [data]);

  // 影响范围只用页面上已有的数据：各链接族最新一次构建的「库内总数」与上次构建耗时
  const latestByFamily: Map<string, LinkBuildRun> = useMemo(() => {
    const map = new Map<string, LinkBuildRun>();
    for (const run of rows) {
      const previous: LinkBuildRun | undefined = map.get(run.family);
      if (previous === undefined || run.startedAt > previous.startedAt) {
        map.set(run.family, run);
      }
    }
    return map;
  }, [rows]);

  const totalEdges: number = useMemo(
    () =>
      Array.from(latestByFamily.values()).reduce(
        (sum: number, run: LinkBuildRun) => sum + run.edges,
        0,
      ),
    [latestByFamily],
  );

  const lastDurationMs: number | null = useMemo(() => {
    const finished: LinkBuildRun | undefined = rows.find(
      (run: LinkBuildRun) => run.finishedAt !== null,
    );
    if (finished === undefined || finished.finishedAt === null) return null;
    const ms: number = dayjs(finished.finishedAt).diff(dayjs(finished.startedAt));
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }, [rows]);

  const fullBuildImpact: string =
    latestByFamily.size > 0
      ? t('runs.confirmImpact', {
          edges: totalEdges,
          duration: durationText(t, lastDurationMs),
        })
      : t('runs.confirmImpactNoData');

  if (!selectedBankId) return null;

  return (
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {t('runs.title')}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => buildMutation.mutate('incremental')}
              disabled={buildMutation.isPending}
            >
              {t('runs.incremental')}
            </Button>
            <DangerAction
              title={t('runs.confirmTitle')}
              impact={
                <>
                  <p>{fullBuildImpact}</p>
                  <p>{t('runs.footnote')}</p>
                </>
              }
              confirm={{ kind: 'checkbox', label: t('runs.confirmCheckbox') }}
              confirmLabel={t('runs.confirmAction')}
              cancelLabel={t('common:cancel')}
              busyLabel={t('runs.building')}
              errorFallback={t('runs.buildFailed')}
              triggerLabel={t('runs.fullReload')}
              triggerVariant="outline"
              triggerSize="sm"
              triggerDisabled={buildMutation.isPending}
              onConfirm={async (): Promise<void> => {
                // 契约不变：mode=full 且必须带 confirmFull
                await buildMutation.mutateAsync('full');
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              {t('common:refresh')}
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {t('runs.footnote')}
        </p>
        {isError && (
          <div role="alert" className="flex items-center justify-between gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-2">
            <p className="text-xs text-destructive">
              {getErrorMessage(error, t('runs.loadFailed'))}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              {t('common:retry')}
            </Button>
          </div>
        )}
        <Table
          columns={columns}
          dataSource={rows}
          rowKey="id"
          loading={isLoading}
          scroll={{ x: 1140, y: 400 }}
          locale={{
            emptyText: (
              <span className="text-sm text-muted-foreground">
                {t('runs.empty')}
              </span>
            ),
          }}
          pagination={{
            current: page,
            pageSize: RUNS_PAGE_SIZE,
            total: data?.total ?? 0,
            onChange: onPageChange,
            showSizeChanger: false,
          }}
        />
      </CardContent>
    </Card>
  );
};

export default LinkBuildRunsPanel;
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpenText, Eye, Layers, Play, RotateCcw } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Table, TableColumnsType } from '@client/src/platform/table';
import type {
  BeliefEventItem,
  ConsolidationRun,
  ConsolidationRunResult,
  InvalidatedMemoryUnit,
  PageResult,
  RestoreInvalidatedResult,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  consolidateBank,
  listBeliefEvents,
  listConsolidationRuns,
  listInvalidated,
  restoreInvalidated,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTimeFull } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Label } from '@client/src/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';

const PAGE_SIZE = 10;

const LIMIT_OPTIONS: { value: string; key: string }[] = [
  { value: '20', key: 'opt20' },
  { value: '40', key: 'opt40' },
  { value: '60', key: 'opt60' },
  { value: '100', key: 'opt100' },
];

const reasonKeyOf = (reason: string): string => {
  if (reason === 'duplicate') return 'reason.duplicate';
  if (reason === 'stale') return 'reason.stale';
  return 'reason.reflect';
};

const renderReasonBadge = (reason: string, label: string) => {
  if (reason === 'duplicate') {
    return (
      <Badge variant="outline" className="border-transparent bg-warning/15 text-warning">
        {label}
      </Badge>
    );
  }
  if (reason === 'stale') {
    return (
      <Badge variant="outline" className="border-transparent bg-muted/15 text-muted-foreground">
        {label}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-transparent bg-info/15 text-info">
      {label}
    </Badge>
  );
};

const shortId = (id: string | null): string => (id ? id.replace(/-/g, '').slice(0, 8) : '');

const renderBeliefBadge = (
  eventType: BeliefEventItem['eventType'],
  label: string,
) => {
  if (eventType === 'supersede') {
    return (
      <Badge variant="outline" className="border-transparent bg-info/15 text-info">
        {label}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-transparent bg-destructive/15 text-destructive">
      {label}
    </Badge>
  );
};

const ConsolidationPage = () => {
  const { t } = useTranslation('consolidation');
  const { selectedBankId } = useBanks();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'consolidation' | 'belief'>('consolidation');

  const [limit, setLimit] = useState('40');
  const [lastResult, setLastResult] = useState<ConsolidationRunResult | null>(null);

  const [runsPage, setRunsPage] = useState(1);
  const [invalidatedPage, setInvalidatedPage] = useState(1);
  const [beliefPage, setBeliefPage] = useState(1);
  const [preimageView, setPreimageView] = useState<BeliefEventItem | null>(null);

  const bankReady = selectedBankId !== '';

  useEffect(() => {
    setRunsPage(1);
    setInvalidatedPage(1);
    setBeliefPage(1);
  }, [selectedBankId]);

  const runsQuery = useQuery<PageResult<ConsolidationRun>>({
    queryKey: ['memory', 'consolidation-runs', selectedBankId, runsPage],
    enabled: bankReady,
    queryFn: async (): Promise<PageResult<ConsolidationRun>> => {
      try {
        return await listConsolidationRuns({
          bankId: selectedBankId,
          page: runsPage,
          pageSize: PAGE_SIZE,
        });
      } catch (err) {
        logger.error('加载巩固分诊数据失败', err);
        throw err;
      }
    },
  });

  const invalidatedQuery = useQuery<PageResult<InvalidatedMemoryUnit>>({
    queryKey: ['memory', 'invalidated', selectedBankId, invalidatedPage],
    enabled: bankReady,
    queryFn: async (): Promise<PageResult<InvalidatedMemoryUnit>> => {
      try {
        return await listInvalidated({
          bankId: selectedBankId,
          page: invalidatedPage,
          pageSize: PAGE_SIZE,
        });
      } catch (err) {
        logger.error('加载巩固分诊数据失败', err);
        throw err;
      }
    },
  });

  const beliefQuery = useQuery<PageResult<BeliefEventItem>>({
    queryKey: ['memory', 'belief-events', selectedBankId, beliefPage],
    enabled: bankReady && tab === 'belief',
    queryFn: async (): Promise<PageResult<BeliefEventItem>> => {
      try {
        return await listBeliefEvents({
          bankId: selectedBankId,
          page: beliefPage,
          pageSize: PAGE_SIZE,
        });
      } catch (err) {
        logger.error('加载信念账本失败', err);
        throw err;
      }
    },
  });

  const runs: ConsolidationRun[] = runsQuery.data?.items ?? [];
  const runsTotal: number = runsQuery.data?.total ?? 0;
  const invalidated: InvalidatedMemoryUnit[] = invalidatedQuery.data?.items ?? [];
  const invalidatedTotal: number = invalidatedQuery.data?.total ?? 0;
  const beliefEvents: BeliefEventItem[] = beliefQuery.data?.items ?? [];
  const beliefTotal: number = beliefQuery.data?.total ?? 0;

  const loading = runsQuery.isFetching || invalidatedQuery.isFetching;
  const beliefLoading = beliefQuery.isFetching;

  const listsErrorSource: unknown = runsQuery.isError
    ? runsQuery.error
    : invalidatedQuery.isError
      ? invalidatedQuery.error
      : null;
  const error: string | null = listsErrorSource === null
    ? null
    : getErrorMessage(listsErrorSource, t('loadFailed'));
  const beliefError: string | null = beliefQuery.isError
    ? getErrorMessage(beliefQuery.error, t('loadFailedBelief'))
    : null;

  const retryLists = (): void => {
    void runsQuery.refetch();
    void invalidatedQuery.refetch();
  };

  const retryBelief = (): void => {
    void beliefQuery.refetch();
  };

  const invalidateLists = (): void => {
    void queryClient.invalidateQueries({
      queryKey: ['memory', 'consolidation-runs', selectedBankId],
    });
    void queryClient.invalidateQueries({
      queryKey: ['memory', 'invalidated', selectedBankId],
    });
  };

  const restoreMutation = useMutation<RestoreInvalidatedResult, unknown, string>({
    mutationFn: (id: string) => restoreInvalidated(id),
    retry: false,
    onSuccess: (result: RestoreInvalidatedResult) => {
      toast.success(
        result.droppedLinks > 0
          ? t('restore.successDropped', {
            links: result.rebuiltLinks,
            dropped: result.droppedLinks,
          })
          : t('restore.success', { links: result.rebuiltLinks }),
      );
      invalidateLists();
    },
    onError: (err) => {
      logger.error('还原存档失败', err);
      toast.error(getErrorMessage(err, t('restore.failed')));
    },
  });

  const runMutation = useMutation<ConsolidationRunResult, unknown, void>({
    mutationFn: () => consolidateBank({ bankId: selectedBankId, limit: Number(limit) }),
    retry: false,
    onSuccess: (result: ConsolidationRunResult) => {
      setLastResult(result);
      toast.success(t('runSuccess', {
        merged: result.merged,
        invalidated: result.invalidated,
      }));
      invalidateLists();
    },
    onError: (err) => {
      logger.error('巩固分诊执行失败', err);
      toast.error(getErrorMessage(err, t('runFailed')));
    },
  });

  const running = runMutation.isPending;
  const restoringId: string | null = restoreMutation.isPending
    ? (restoreMutation.variables ?? null)
    : null;

  const handleRestore = (unit: InvalidatedMemoryUnit): void => {
    if (!unit.restorable || restoringId !== null) return;
    restoreMutation.mutate(unit.id);
  };

  const handleRun = (): void => {
    if (!selectedBankId || running) return;
    runMutation.mutate();
  };

  const runColumns: TableColumnsType<ConsolidationRun> = [
    {
      title: t('common:time'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (createdAt: string) => (
        <span className="font-mono text-xs">{formatDateTimeFull(createdAt)}</span>
      ),
    },
    {
      title: t('columns.candidates'),
      dataIndex: 'candidates',
      key: 'candidates',
      width: 90,
      align: 'right',
      render: (v: number) => <span className="font-mono">{v}</span>,
    },
    {
      title: t('columns.merged'),
      dataIndex: 'merged',
      key: 'merged',
      width: 110,
      align: 'right',
      render: (v: number) => <span className="font-mono text-warning">{v}</span>,
    },
    {
      title: t('columns.invalidated'),
      dataIndex: 'invalidated',
      key: 'invalidated',
      width: 110,
      align: 'right',
      render: (v: number) => <span className="font-mono text-muted-foreground">{v}</span>,
    },
    {
      title: t('columns.detailSummary'),
      dataIndex: 'detail',
      key: 'detail',
      ellipsis: true,
      render: (detail: string | null) => (
        <span title={detail ?? ''} className="block truncate text-xs text-muted-foreground">
          {detail ?? '-'}
        </span>
      ),
    },
  ];

  const invalidatedColumns: TableColumnsType<InvalidatedMemoryUnit> = [
    {
      title: t('common:time'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (createdAt: string) => (
        <span className="font-mono text-xs">{formatDateTimeFull(createdAt)}</span>
      ),
    },
    {
      title: t('columns.sourceTable'),
      dataIndex: 'sourceTable',
      key: 'sourceTable',
      width: 130,
      render: (sourceTable: string) => (
        <span className="font-mono text-xs">{sourceTable}</span>
      ),
    },
    {
      title: t('columns.reason'),
      dataIndex: 'reason',
      key: 'reason',
      width: 110,
      render: (reason: string) =>
        renderReasonBadge(reason, t(reasonKeyOf(reason))),
    },
    {
      title: t('columns.content'),
      dataIndex: 'content',
      key: 'content',
      ellipsis: true,
      render: (content: string) => <span title={content} className="block truncate">{content}</span>,
    },
    {
      title: t('columns.detail'),
      dataIndex: 'detail',
      key: 'detail',
      ellipsis: true,
      render: (detail: string | null) => (
        <span title={detail ?? ''} className="block truncate text-xs text-muted-foreground">
          {detail ?? '-'}
        </span>
      ),
    },
    {
      title: t('restore.action'),
      key: 'restore',
      width: 120,
      render: (_: unknown, unit: InvalidatedMemoryUnit) =>
        unit.restoredAt !== null ? (
          <Badge variant="outline" className="font-mono text-xs text-success">
            {t('restore.restored')}
          </Badge>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={!unit.restorable || restoringId !== null}
            onClick={() => void handleRestore(unit)}
            aria-label={t('restore.aria', { id: unit.sourceId })}
          >
            <RotateCcw className="mr-1 h-3.5 w-3.5" />
            {restoringId === unit.id ? t('restore.pending') : t('restore.action')}
          </Button>
        ),
    },
  ];

  const beliefColumns: TableColumnsType<BeliefEventItem> = [
    {
      title: t('common:time'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (createdAt: string) => (
        <span className="font-mono text-xs">{formatDateTimeFull(createdAt)}</span>
      ),
    },
    {
      title: t('columns.eventType'),
      dataIndex: 'eventType',
      key: 'eventType',
      width: 100,
      render: (eventType: BeliefEventItem['eventType']) =>
        renderBeliefBadge(eventType, t(`belief.event.${eventType}`)),
    },
    {
      title: t('columns.subject'),
      dataIndex: 'subject',
      key: 'subject',
      ellipsis: true,
      render: (subject: string) => (
        <span title={subject} className="block truncate text-sm">
          {subject}
        </span>
      ),
    },
    {
      title: t('columns.ids'),
      key: 'ids',
      width: 180,
      render: (_v: unknown, row: BeliefEventItem) => {
        const oldId = shortId(row.oldId);
        const newId = shortId(row.newId);
        if (!oldId && !newId) return '-';
        if (!newId) return <span className="font-mono text-xs">{oldId}</span>;
        if (!oldId) return <span className="font-mono text-xs">→ {newId}</span>;
        return (
          <span className="font-mono text-xs">
            {oldId} <span className="text-muted-foreground">→</span> {newId}
          </span>
        );
      },
    },
    {
      title: t('common:detail'),
      dataIndex: 'detail',
      key: 'detail',
      ellipsis: true,
      render: (detail: string | null) => (
        <span title={detail ?? ''} className="block truncate text-xs text-muted-foreground">
          {detail ?? '-'}
        </span>
      ),
    },
    {
      title: t('columns.preimage'),
      key: 'preimage',
      width: 90,
      render: (_v: unknown, row: BeliefEventItem) =>
        row.preimage ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('restore.preimageAria', { subject: row.subject })}
            onClick={() => setPreimageView(row)}
          >
            <Eye aria-hidden />
            {t('restore.view')}
          </Button>
        ) : (
          '-'
        ),
    },
  ];

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Layers}
    >
      <Tabs
        value={tab}
        onValueChange={(v: string) => {
          if (v === 'consolidation' || v === 'belief') setTab(v);
        }}
      >
        <TabsList>
          <TabsTrigger value="consolidation">{t('tabs.consolidation')}</TabsTrigger>
          <TabsTrigger value="belief">{t('tabs.belief')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === 'consolidation' ? (
        <>
      {/* 触发卡片 */}
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('trigger.title')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            {t('trigger.description')}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="consolidate-limit">{t('trigger.limitLabel')}</Label>
              <Select value={limit} onValueChange={setLimit} disabled={running}>
                <SelectTrigger id="consolidate-limit" className="w-40">
                  <SelectValue placeholder={t('trigger.limitPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {LIMIT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(`limits.${option.key}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              onClick={() => void handleRun()}
              disabled={!selectedBankId || running}
              aria-label={t('trigger.startAria')}
            >
              <Play aria-hidden />
              {running ? t('trigger.running') : t('trigger.start')}
            </Button>
            {!selectedBankId && (
              <span className="text-sm text-muted-foreground">{t('noBank')}</span>
            )}
          </div>
          {lastResult && (
            <div className="flex flex-wrap gap-4 rounded-2xl bg-muted/40 p-4 text-sm">
              <span className="text-muted-foreground">{t('trigger.lastRun')}</span>
              <span>
                {t('trigger.candidates')}{' '}
                <span className="font-mono">{lastResult.candidates}</span>
              </span>
              <span>
                {t('trigger.merged')}{' '}
                <span className="font-mono text-warning">{lastResult.merged}</span>
              </span>
              <span>
                {t('trigger.invalidated')}{' '}
                <span className="font-mono text-muted-foreground">{lastResult.invalidated}</span>
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {error && (
        <div className="flex flex-col items-start gap-2 py-2 text-sm text-destructive">
          {error}
          <Button variant="outline" size="sm" onClick={() => retryLists()}>
            {t('common:retry')}
          </Button>
        </div>
      )}

      {/* 运行记录 */}
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('runs.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {!selectedBankId ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {t('noBank')}
            </div>
          ) : (
            <Table
              columns={runColumns}
              dataSource={runs}
              loading={loading}
              rowKey="id"
              scroll={{ x: 800, y: 360 }}
              locale={{ emptyText: t('runs.empty') }}
              pagination={{
                current: runsPage,
                pageSize: PAGE_SIZE,
                total: runsTotal,
                showSizeChanger: false,
                onChange: (nextPage: number) => setRunsPage(nextPage),
              }}
            />
          )}
        </CardContent>
      </Card>

      {/* 撤回存档 */}
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('archives.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {!selectedBankId ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {t('noBank')}
            </div>
          ) : (
            <Table
              columns={invalidatedColumns}
              dataSource={invalidated}
              loading={loading}
              rowKey="id"
              scroll={{ x: 1120, y: 400 }}
              locale={{ emptyText: t('archives.empty') }}
              pagination={{
                current: invalidatedPage,
                pageSize: PAGE_SIZE,
                total: invalidatedTotal,
                showSizeChanger: false,
                onChange: (nextPage: number) => setInvalidatedPage(nextPage),
              }}
            />
          )}
        </CardContent>
      </Card>
        </>
      ) : (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base font-medium">
              <BookOpenText className="h-4 w-4" aria-hidden />
              {t('belief.title')}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              {t('belief.description')}
            </p>
            {beliefError && (
              <div className="flex flex-col items-start gap-2 py-2 text-sm text-destructive">
                {beliefError}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => retryBelief()}
                >
                  {t('common:retry')}
                </Button>
              </div>
            )}
            {!selectedBankId ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                {t('noBank')}
              </div>
            ) : (
              <Table
                columns={beliefColumns}
                dataSource={beliefEvents}
                loading={beliefLoading}
                rowKey="id"
                scroll={{ x: 1100, y: 420 }}
                locale={{ emptyText: t('belief.empty') }}
                pagination={{
                  current: beliefPage,
                  pageSize: PAGE_SIZE,
                  total: beliefTotal,
                  showSizeChanger: false,
                  onChange: (nextPage: number) => setBeliefPage(nextPage),
                }}
              />
            )}
          </CardContent>
        </Card>
      )}

      <Dialog
        open={preimageView !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setPreimageView(null);
        }}
      >
        <DialogContent className="max-w-2xl rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t('belief.preimageTitle')}</DialogTitle>
            <DialogDescription className="truncate">
              {preimageView?.subject ?? ''}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-2xl bg-muted/40 p-4 text-sm leading-relaxed">
            {preimageView?.preimage ?? ''}
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};

export default ConsolidationPage;

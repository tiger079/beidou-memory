import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCheck, Scale, ScanSearch } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Table, TableColumnsType } from '@client/src/platform/table';
import { toast } from 'sonner';
import type {
  ContradictionAction,
  ContradictionPairStatus,
  ContradictionPairView,
  ContradictionResolveResult,
  ContradictionRunResult,
  PageResult,
} from '@shared/api.interface';
import { CONTRADICTION_PAIR_STATUSES } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  listContradictions,
  resolveContradiction,
  triggerContradictionScan,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { toLocalTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';

const PAGE_SIZE = 10;

const STATUS_BADGE_VARIANT: Record<
  ContradictionPairStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  pending: 'destructive',
  keep_a: 'default',
  keep_b: 'default',
  dismissed: 'secondary',
};

type StatusFilter = 'all' | ContradictionPairStatus;

const STATUS_OPTIONS: { value: StatusFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'status.all' },
  ...CONTRADICTION_PAIR_STATUSES.map((s: ContradictionPairStatus) => ({
    value: s,
    labelKey: `status.${s}`,
  })),
];

const NETWORK_KEYS: Record<string, string> = {
  world_facts: 'network.world_facts',
  experiences: 'network.experiences',
  observations: 'network.observations',
};

interface SideExcerptProps {
  side: 'A' | 'B';
  network: string;
  excerpt: string;
  id: string;
}

const SideExcerpt = ({ side, network, excerpt, id }: SideExcerptProps) => {
  const { t } = useTranslation('contradictions');
  const networkKey: string | undefined = NETWORK_KEYS[network];
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs font-semibold text-muted-foreground">
        {side}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            {networkKey ? t(networkKey) : network}
          </span>
          <span className="truncate font-mono text-xs text-muted-foreground" title={id}>
            {id}
          </span>
        </div>
        <p className="mt-0.5 break-words text-xs leading-relaxed">{excerpt}</p>
      </div>
    </div>
  );
};

interface PendingDecision {
  pair: ContradictionPairView;
  action: 'keep_a' | 'keep_b';
}

const ContradictionsPage = () => {
  const { t } = useTranslation('contradictions');
  const { selectedBankId } = useBanks();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [pendingDecision, setPendingDecision] = useState<PendingDecision | null>(null);

  useEffect(() => {
    setPage(1);
    setStatus('all');
  }, [selectedBankId]);

  const listQuery = useQuery<PageResult<ContradictionPairView>>({
    queryKey: ['memory', 'contradictions', selectedBankId, page, status],
    enabled: Boolean(selectedBankId),
    queryFn: async (): Promise<PageResult<ContradictionPairView>> => {
      try {
        return await listContradictions({
          bankId: selectedBankId,
          page,
          pageSize: PAGE_SIZE,
          status: status === 'all' ? undefined : status,
        });
      } catch (err) {
        logger.error('加载矛盾对列表失败', err);
        throw err;
      }
    },
  });

  const items: ContradictionPairView[] = listQuery.data?.items ?? [];
  const total: number = listQuery.data?.total ?? 0;
  const loading = listQuery.isFetching;
  const error: string | null = listQuery.isError
    ? getErrorMessage(listQuery.error, t('loadFailed'))
    : null;

  const invalidateList = (): void => {
    void queryClient.invalidateQueries({
      queryKey: ['memory', 'contradictions', selectedBankId],
    });
  };

  const scanMutation = useMutation<ContradictionRunResult, unknown, void>({
    mutationFn: () => triggerContradictionScan(selectedBankId),
    retry: false,
    onSuccess: (result: ContradictionRunResult) => {
      const successKey: string = result.skipped
        ? result.timedOut
          ? 'scanSuccessSkippedTimeout'
          : 'scanSuccessSkipped'
        : result.timedOut
          ? 'scanSuccessTimeout'
          : 'scanSuccess';
      toast.success(
        t(successKey, {
          pool: result.candidatePool,
          prescreened: result.pairsPrescreened,
          found: result.contradictionsFound,
        }),
      );
      setPage(1);
      invalidateList();
    },
    onError: (err) => {
      logger.error('触发矛盾巡检失败', err);
      toast.error(getErrorMessage(err, t('scanFailed')));
    },
  });

  const resolveMutation = useMutation<
    ContradictionResolveResult,
    unknown,
    { id: string; action: ContradictionAction }
  >({
    mutationFn: (payload: { id: string; action: ContradictionAction }) =>
      resolveContradiction(selectedBankId, payload.id, payload.action),
    retry: false,
    onSuccess: (
      result: ContradictionResolveResult,
      variables: { id: string; action: ContradictionAction },
    ) => {
      const message: string = t('resolveSuccess', {
        status: t(`status.${result.status}`),
      });
      if (variables.action === 'dismiss') {
        toast.success(message);
      } else {
        toast.success(message, {
          action: { label: t('viewBelief'), onClick: () => navigate('/consolidation') },
        });
      }
      invalidateList();
    },
    onError: (err) => {
      logger.error('矛盾对裁决失败', err);
      toast.error(getErrorMessage(err, t('resolveFailed')));
    },
  });

  const scanning = scanMutation.isPending;
  const resolvingId: string | null = resolveMutation.isPending
    ? (resolveMutation.variables?.id ?? null)
    : null;

  const handleScan = (): void => {
    if (!selectedBankId) return;
    scanMutation.mutate();
  };

  const handleResolve = (
    pair: ContradictionPairView,
    action: 'keep_a' | 'keep_b' | 'dismiss',
  ): void => {
    if (!selectedBankId) return;
    if (action === 'dismiss') {
      resolveMutation.mutate({ id: pair.id, action });
      return;
    }
    setPendingDecision({ pair, action });
  };

  const handleConfirmDecision = (): void => {
    if (pendingDecision === null || !selectedBankId) return;
    resolveMutation.mutate({ id: pendingDecision.pair.id, action: pendingDecision.action });
    setPendingDecision(null);
  };

  const replacedSide: 'A' | 'B' | null =
    pendingDecision === null ? null : pendingDecision.action === 'keep_a' ? 'B' : 'A';
  const replacedExcerpt: string =
    pendingDecision === null
      ? ''
      : pendingDecision.action === 'keep_a'
        ? pendingDecision.pair.sideBExcerpt
        : pendingDecision.pair.sideAExcerpt;

  const columns: TableColumnsType<ContradictionPairView> = [
    {
      title: t('columns.pair'),
      key: 'pair',
      render: (_: unknown, row: ContradictionPairView) => (
        <div className="flex flex-col gap-2 py-1" style={{ minWidth: 0 }}>
          <SideExcerpt
            side="A"
            network={row.sideANetwork}
            excerpt={row.sideAExcerpt}
            id={row.sideAId}
          />
          <div className="border-t border-dashed" />
          <SideExcerpt
            side="B"
            network={row.sideBNetwork}
            excerpt={row.sideBExcerpt}
            id={row.sideBId}
          />
        </div>
      ),
    },
    {
      title: t('columns.reason'),
      dataIndex: 'llmReason',
      key: 'llmReason',
      width: 220,
      render: (reason: string | null) => (
        <p className="break-words text-xs leading-relaxed text-muted-foreground">
          {reason ?? '—'}
        </p>
      ),
    },
    {
      title: t('common:status'),
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (value: ContradictionPairStatus) => (
        <Badge variant={STATUS_BADGE_VARIANT[value] ?? 'outline'}>
          {t(`status.${value}`)}
        </Badge>
      ),
    },
    {
      title: t('columns.resolvedAt'),
      dataIndex: 'resolvedAt',
      key: 'resolvedAt',
      width: 150,
      render: (value: string | null) => toLocalTime(value),
    },
    {
      title: t('common:actions'),
      key: 'actions',
      width: 230,
      render: (_: unknown, row: ContradictionPairView) =>
        row.status === 'pending' ? (
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={resolvingId === row.id}
              onClick={() => void handleResolve(row, 'keep_a')}
            >
              {t('status.keep_a')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={resolvingId === row.id}
              onClick={() => void handleResolve(row, 'keep_b')}
            >
              {t('status.keep_b')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={resolvingId === row.id}
              onClick={() => void handleResolve(row, 'dismiss')}
            >
              {t('status.dismissed')}
            </Button>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">{t('resolved')}</span>
        ),
    },
  ];

  return (
    <PageShell
      icon={Scale}
      title={t('title')}
      description={t('description')}
    >
      <Card>
        <CardContent className="p-6">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Select
              value={status}
              onValueChange={(v: string) => {
                setStatus(v as StatusFilter);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-36" aria-label={t('statusFilterAria')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {t(opt.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="font-mono text-xs text-muted-foreground">
              {t('total', { count: total })}
            </span>
            <div className="ml-auto">
              <Button onClick={() => void handleScan()} disabled={scanning || !selectedBankId}>
                {scanning ? (
                  <>
                    <ScanSearch className="mr-1.5 h-4 w-4" />
                    {t('scanning')}
                  </>
                ) : (
                  <>
                    <ScanSearch className="mr-1.5 h-4 w-4" />
                    {t('scan')}
                  </>
                )}
              </Button>
            </div>
          </div>

          {error !== null && (
            <div className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
              <Button
                variant="ghost"
                size="sm"
                className="ml-2"
                onClick={() => void listQuery.refetch()}
              >
                {t('common:retry')}
              </Button>
            </div>
          )}

          <Table<ContradictionPairView>
            rowKey="id"
            columns={columns}
            dataSource={items}
            loading={loading}
            scroll={{ x: 1100, y: 500 }}
            pagination={{
              current: page,
              pageSize: PAGE_SIZE,
              total,
              onChange: (p: number) => setPage(p),
              showSizeChanger: false,
            }}
            locale={{
              emptyText: (
                <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
                  <CheckCheck className="h-8 w-8 opacity-40" />
                  <p className="text-sm">{t('emptyTitle')}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('emptyHint')}
                  </p>
                </div>
              ),
            }}
          />
        </CardContent>
      </Card>

      <AlertDialog
        open={pendingDecision !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setPendingDecision(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('dialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('dialog.description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {replacedSide !== null && (
            <div className="flex flex-col gap-1.5 rounded-xl border bg-muted/30 px-3 py-2">
              <span className="text-xs text-muted-foreground">
                {t('dialog.replaced', { side: replacedSide })}
              </span>
              <p className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-sm">
                {replacedExcerpt}
              </p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction disabled={resolveMutation.isPending} onClick={handleConfirmDecision}>
              {t('dialog.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
};

export default ContradictionsPage;

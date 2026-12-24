import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RotateCcw } from 'lucide-react';
import { logger } from '@client/src/platform/logger';
import type { TableColumnsType } from '@client/src/platform/table';
import { Table } from '@client/src/platform/table';
import {
  ENTITY_MERGE_DECISION_STATUSES,
  isEntityMergeDecisionStatus,
  type EntityMergeDecisionItem,
  type EntityMergeDecisionListResult,
  type EntityMergeDecisionStatus,
  type EntityMergeRestoreResult,
} from '@shared/api.interface';
import {
  listEntityMergeDecisions,
  restoreEntityMerge,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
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
import { decisionStatusClass } from './cluster-utils';

interface EntityMergeDecisionsTabProps {
  bankId: string;
}

type DecisionStatusFilter = 'all' | EntityMergeDecisionStatus;

const PAGE_SIZE = 10;

const STATUS_FILTER_OPTIONS: { value: DecisionStatusFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'decisionStatus.all' },
  ...ENTITY_MERGE_DECISION_STATUSES.map(
    (status: EntityMergeDecisionStatus) => ({
      value: status,
      labelKey: `decisionStatus.${status}`,
    }),
  ),
];

const restoreHintKeyOf = (item: EntityMergeDecisionItem): string | null => {
  if (item.status === 'restored') return 'decisions.restoreHint.restored';
  if (!item.preimageComplete) return 'decisions.restoreHint.incomplete';
  if (!item.canRestore) return 'decisions.restoreHint.blocked';
  return null;
};

const DecisionTableSkeleton = () => (
  <div className="flex flex-col gap-2">
    {Array.from({ length: 5 }).map((_unused: unknown, index: number) => (
      <div key={index} className="flex items-center gap-4 border-b px-2 py-3">
        <Skeleton className="h-4 w-1/6" />
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-8 w-16" />
      </div>
    ))}
  </div>
);

const EntityMergeDecisionsTab = ({ bankId }: EntityMergeDecisionsTabProps) => {
  const { t } = useTranslation('entityMerge');
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<DecisionStatusFilter>('all');
  const [page, setPage] = useState(1);
  const [restoreTarget, setRestoreTarget] =
    useState<EntityMergeDecisionItem | null>(null);

  useEffect(() => {
    setPage(1);
  }, [bankId, status]);

  const decisionsQuery = useQuery<EntityMergeDecisionListResult>({
    queryKey: ['memory', 'entity-merge', 'decisions', bankId, status, page],
    queryFn: async (): Promise<EntityMergeDecisionListResult> =>
      listEntityMergeDecisions(
        bankId,
        status === 'all' ? undefined : status,
        page,
        PAGE_SIZE,
      ),
    enabled: Boolean(bankId),
    retry: false,
  });

  const restoreMutation = useMutation<EntityMergeRestoreResult, unknown, string>({
    mutationFn: async (decisionId: string): Promise<EntityMergeRestoreResult> => {
      if (!bankId) throw new Error(t('noBank'));
      return restoreEntityMerge(bankId, decisionId);
    },
    retry: false,
    onSuccess: async (result: EntityMergeRestoreResult) => {
      toast.success(
        t('decisions.restoreSuccess', {
          entities: result.entitiesRestored,
          relations: result.relationsRestored,
          memories: result.memoriesRestored,
        }),
      );
      setRestoreTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['memory', 'entity-merge'] }),
        queryClient.invalidateQueries({ queryKey: ['memory', 'entities'] }),
      ]);
    },
    onError: (err: unknown) => {
      logger.error('实体合并还原失败', err);
      toast.error(getErrorMessage(err, t('decisions.restoreFailed')));
      setRestoreTarget(null);
    },
  });

  const items: EntityMergeDecisionItem[] = decisionsQuery.data?.items ?? [];
  const total: number = decisionsQuery.data?.total ?? 0;

  const columns: TableColumnsType<EntityMergeDecisionItem> = useMemo(
    () => [
      {
        title: t('decisions.columns.canonical'),
        dataIndex: 'canonical',
        key: 'canonical',
        width: 180,
        render: (canonical: string) => (
          <span className="font-medium break-words">{canonical}</span>
        ),
      },
      {
        title: t('decisions.columns.variants'),
        dataIndex: 'variants',
        key: 'variants',
        width: 220,
        render: (variants: string[]) => (
          <span className="font-mono text-xs break-words text-muted-foreground">
            {variants.length > 0 ? variants.join(' / ') : '—'}
          </span>
        ),
      },
      {
        title: t('common:status'),
        dataIndex: 'status',
        key: 'status',
        width: 110,
        render: (value: EntityMergeDecisionStatus) => (
          <Badge variant="outline" className={decisionStatusClass(value)}>
            {t(`decisionStatus.${value}`)}
          </Badge>
        ),
      },
      {
        title: t('decisions.columns.reason'),
        dataIndex: 'reason',
        key: 'reason',
        width: 240,
        render: (reason: string | null, record: EntityMergeDecisionItem) => (
          <div className="flex flex-col gap-1">
            <span className="text-sm break-words text-foreground/90">
              {reason && reason.length > 0 ? reason : '—'}
            </span>
            {record.status === 'dismissed' && (
              <span className="font-mono text-xs text-muted-foreground">
                {t('decisions.dismissedNote')}
              </span>
            )}
          </div>
        ),
      },
      {
        title: t('decisions.columns.resolvedAt'),
        dataIndex: 'resolvedAt',
        key: 'resolvedAt',
        width: 160,
        render: (resolvedAt: string | null) => (
          <span className="font-mono text-xs text-muted-foreground">
            {formatDateTime(resolvedAt)}
          </span>
        ),
      },
      {
        title: t('decisions.columns.result'),
        dataIndex: 'result',
        key: 'result',
        width: 260,
        render: (result: EntityMergeDecisionItem['result']) =>
          result ? (
            <span className="flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
              <span className="whitespace-nowrap">
                {t('decisions.result.entities', { count: result.entitiesMerged })}
              </span>
              <span className="whitespace-nowrap">
                {t('decisions.result.relations', { count: result.relationsRewritten })}
              </span>
              <span className="whitespace-nowrap">
                {t('decisions.result.dedup', { count: result.relationsDeduped })}
              </span>
              <span className="whitespace-nowrap">
                {t('decisions.result.retagged', { count: result.memoriesRetagged })}
              </span>
            </span>
          ) : (
            <span className="font-mono text-xs text-muted-foreground">—</span>
          ),
      },
      {
        title: t('common:actions'),
        key: 'actions',
        width: 120,
        render: (_unused: unknown, record: EntityMergeDecisionItem) => {
          const hintKey: string | null = restoreHintKeyOf(record);
          const hint: string | null = hintKey === null ? null : t(hintKey);
          const disabled: boolean =
            hint !== null || restoreMutation.isPending;
          return (
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              title={hint ?? t('decisions.restoreAria', { name: record.canonical })}
              onClick={() => setRestoreTarget(record)}
            >
              <RotateCcw aria-hidden />
              {t('restore')}
            </Button>
          );
        },
      },
    ],
    [restoreMutation.isPending, t],
  );

  if (!bankId) {
    return (
      <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        {t('noBank')}
      </div>
    );
  }

  const error: string | null = decisionsQuery.error
    ? getErrorMessage(decisionsQuery.error, t('decisions.loadFailed'))
    : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">{t('common:status')}</span>
          <Select
            value={status}
            onValueChange={(value: string) => {
              if (value === 'all') {
                setStatus('all');
                return;
              }
              if (isEntityMergeDecisionStatus(value)) setStatus(value);
            }}
          >
            <SelectTrigger className="w-40" aria-label={t('decisions.filterAria')}>
              <SelectValue placeholder={t('decisions.filterPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTER_OPTIONS.map(
                (option: { value: DecisionStatusFilter; labelKey: string }) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        </div>
        <Badge variant="outline" className="font-mono text-xs text-muted-foreground">
          {t('decisions.count', { count: total })}
        </Badge>
      </div>

      <div className="rounded-3xl border bg-card p-4">
        {decisionsQuery.isLoading ? (
          <DecisionTableSkeleton />
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-6 text-sm text-destructive">
            {error}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void decisionsQuery.refetch()}
            >
              {t('common:retry')}
            </Button>
          </div>
        ) : (
          <Table
            columns={columns}
            dataSource={items}
            rowKey="id"
            scroll={{ x: 1200, y: 500 }}
            locale={{ emptyText: t('decisions.empty') }}
            pagination={{
              current: page,
              pageSize: PAGE_SIZE,
              total,
              showSizeChanger: false,
              onChange: (nextPage: number) => setPage(nextPage),
            }}
          />
        )}
      </div>

      <AlertDialog
        open={restoreTarget !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setRestoreTarget(null);
        }}
      >
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('decisions.confirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('decisions.confirmDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {restoreTarget && (
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium break-words">
                {restoreTarget.canonical}
              </p>
              <p className="font-mono text-xs break-words text-muted-foreground">
                {restoreTarget.variants.join(' / ') || '—'}
              </p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restoreMutation.isPending}>
              {t('common:cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={restoreMutation.isPending}
              onClick={() => {
                if (restoreTarget) restoreMutation.mutate(restoreTarget.id);
              }}
            >
              {restoreMutation.isPending ? t('restoring') : t('decisions.confirmRestore')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default EntityMergeDecisionsTab;

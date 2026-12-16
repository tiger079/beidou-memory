import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import { logger } from '@client/src/platform/logger';
import {
  isEntityMergeTier,
  type EntityMergeCluster,
  type EntityMergeDecisionItem,
  type EntityMergePreviewCluster,
  type EntityMergePreviewResult,
  type EntityMergeResult,
  type EntityMergeTier,
} from '@shared/api.interface';
import {
  dismissEntityMerge,
  mergeEntities,
  previewEntityMerge,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import MergeClusterRow from './MergeClusterRow';
import MergeConfirmDialog from './MergeConfirmDialog';
import DismissClusterDialog from './DismissClusterDialog';
import {
  TIER_FILTER_OPTIONS,
  filterClusters,
  type TierFilter,
} from './cluster-utils';

interface EntityMergePendingTabProps {
  bankId: string;
}

const TIER_STAT_ORDER: EntityMergeTier[] = ['caution', 'decorative', 'writing'];

const ClusterListSkeleton = () => (
  <div className="flex flex-col gap-2">
    {Array.from({ length: 5 }).map((_unused: unknown, index: number) => (
      <div key={index} className="flex items-start gap-3 rounded-3xl border p-4">
        <Skeleton className="mt-1 h-4 w-4 rounded" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-2/3" />
        </div>
        <Skeleton className="h-8 w-24" />
      </div>
    ))}
  </div>
);

const EntityMergePendingTab = ({ bankId }: EntityMergePendingTabProps) => {
  const { t } = useTranslation('entityMerge');
  const queryClient = useQueryClient();
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [details, setDetails] = useState<Record<string, EntityMergePreviewCluster>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dismissTargets, setDismissTargets] = useState<
    EntityMergePreviewCluster[] | null
  >(null);

  // 切库：清空筛选与选择（caution 档一律不自动勾选，初始选择为空）
  useEffect(() => {
    setSelected([]);
    setDetails({});
    setTierFilter('all');
    setKeyword('');
    setConfirmOpen(false);
    setDismissTargets(null);
  }, [bankId]);

  const previewQuery = useQuery<EntityMergePreviewResult>({
    queryKey: ['memory', 'entity-merge', 'preview', bankId],
    queryFn: async (): Promise<EntityMergePreviewResult> =>
      previewEntityMerge(bankId),
    enabled: Boolean(bankId),
    retry: false,
  });

  const clusters: EntityMergePreviewCluster[] = previewQuery.data?.clusters ?? [];

  const tierCounts = useMemo(() => {
    const counts: Record<EntityMergeTier, number> = {
      caution: 0,
      decorative: 0,
      writing: 0,
    };
    clusters.forEach((cluster: EntityMergePreviewCluster) => {
      counts[cluster.tier] += 1;
    });
    return counts;
  }, [clusters]);

  const filteredClusters: EntityMergePreviewCluster[] = useMemo(
    () => filterClusters(clusters, tierFilter, keyword),
    [clusters, tierFilter, keyword],
  );

  const selectedClusters: EntityMergePreviewCluster[] = useMemo(
    () =>
      clusters.filter((cluster: EntityMergePreviewCluster) =>
        selected.includes(cluster.canonical),
      ),
    [clusters, selected],
  );

  const handleDetailLoaded = useCallback(
    (detail: EntityMergePreviewCluster): void => {
      setDetails((prev: Record<string, EntityMergePreviewCluster>) =>
        prev[detail.canonical] === detail
          ? prev
          : { ...prev, [detail.canonical]: detail },
      );
    },
    [],
  );

  const toggleSelected = useCallback(
    (canonical: string, checked: boolean): void => {
      setSelected((prev: string[]) => {
        if (checked) {
          return prev.includes(canonical) ? prev : [...prev, canonical];
        }
        return prev.filter((item: string) => item !== canonical);
      });
    },
    [],
  );

  const mergeMutation = useMutation<
    EntityMergeResult,
    unknown,
    { clusters: EntityMergeCluster[]; reason: string }
  >({
    mutationFn: async (payload: {
      clusters: EntityMergeCluster[];
      reason: string;
    }): Promise<EntityMergeResult> => {
      if (!bankId) throw new Error(t('noBank'));
      return mergeEntities({
        bankId,
        clusters: payload.clusters,
        reason: payload.reason.length > 0 ? payload.reason : undefined,
      });
    },
    retry: false,
    onSuccess: async (result: EntityMergeResult) => {
      toast.success(
        t('pending.mergeSuccess', {
          entities: result.entitiesMerged,
          relations: result.relationsRewritten,
        }),
      );
      setConfirmOpen(false);
      setSelected([]);
      setDetails({});
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['memory', 'entity-merge'] }),
        queryClient.invalidateQueries({ queryKey: ['memory', 'entities'] }),
      ]);
    },
    onError: (err: unknown) => {
      logger.error('实体合并失败', err);
      toast.error(getErrorMessage(err, t('pending.mergeFailed')));
      setConfirmOpen(false);
    },
  });

  const dismissMutation = useMutation<
    EntityMergeDecisionItem[],
    unknown,
    { clusters: EntityMergePreviewCluster[]; reason: string }
  >({
    mutationFn: async (payload: {
      clusters: EntityMergePreviewCluster[];
      reason: string;
    }): Promise<EntityMergeDecisionItem[]> => {
      if (!bankId) throw new Error(t('noBank'));
      return Promise.all(
        payload.clusters.map((cluster: EntityMergePreviewCluster) =>
          dismissEntityMerge({
            bankId,
            canonical: cluster.canonical,
            variants: cluster.variants,
            reason: payload.reason.length > 0 ? payload.reason : undefined,
          }),
        ),
      );
    },
    retry: false,
    onSuccess: async (results: EntityMergeDecisionItem[]) => {
      const dismissed: string[] = results.map(
        (item: EntityMergeDecisionItem) => item.canonical,
      );
      toast.success(t('pending.dismissSuccess', { count: dismissed.length }));
      setSelected((prev: string[]) =>
        prev.filter((canonical: string) => !dismissed.includes(canonical)),
      );
      setDismissTargets(null);
      await queryClient.invalidateQueries({ queryKey: ['memory', 'entity-merge'] });
    },
    onError: (err: unknown) => {
      logger.error('实体合并否决失败', err);
      toast.error(getErrorMessage(err, t('pending.dismissFailed')));
      setDismissTargets(null);
    },
  });

  const handleConfirmMerge = (reason: string): void => {
    const payloadClusters: EntityMergeCluster[] = selectedClusters.map(
      (cluster: EntityMergePreviewCluster) => ({
        canonical: cluster.canonical,
        variants: cluster.variants,
      }),
    );
    if (payloadClusters.length === 0) return;
    mergeMutation.mutate({ clusters: payloadClusters, reason });
  };

  const handleDismissSubmit = (reason: string): void => {
    if (dismissTargets === null || dismissTargets.length === 0) return;
    dismissMutation.mutate({ clusters: dismissTargets, reason });
  };

  if (!bankId) {
    return (
      <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        {t('noBank')}
      </div>
    );
  }

  const previewError: string | null = previewQuery.error
    ? getErrorMessage(previewQuery.error, t('pending.loadFailed'))
    : null;

  return (
    <div className="flex flex-col gap-4">
      {/* 三档概览 */}
      <div className="grid gap-4 sm:grid-cols-3" data-ai-section-type="card-stat">
        {TIER_STAT_ORDER.map((tier: EntityMergeTier) => (
          <div
            key={tier}
            className="flex flex-col gap-1 rounded-3xl border bg-card p-4"
          >
            <span className="font-mono text-xs text-muted-foreground">
              {t(`tier.${tier}`)}
            </span>
            <span className="font-mono text-3xl text-primary">
              {tierCounts[tier]}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {t('pending.clusterUnit')}
            </span>
          </div>
        ))}
      </div>
      <p className="font-mono text-xs text-muted-foreground">
        {t('pending.dismissedHint', {
          dismissed: previewQuery.data?.dismissedCount ?? 0,
          exempt: previewQuery.data?.exemptSkillNames ?? 0,
        })}
      </p>

      {/* 筛选 */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label
            className="font-mono text-xs font-normal text-muted-foreground"
            htmlFor="entity-merge-tier"
          >
            {t('pending.filterTier')}
          </Label>
          <Select
            value={tierFilter}
            onValueChange={(value: string) =>
              setTierFilter(
                value === 'all'
                  ? 'all'
                  : isEntityMergeTier(value)
                    ? value
                    : 'all',
              )
            }
          >
            <SelectTrigger id="entity-merge-tier" className="w-40">
              <SelectValue placeholder={t('pending.filterTierPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {TIER_FILTER_OPTIONS.map(
                (option: { value: TierFilter; labelKey: string }) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label
            className="font-mono text-xs font-normal text-muted-foreground"
            htmlFor="entity-merge-keyword"
          >
            {t('pending.filterKeyword')}
          </Label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="entity-merge-keyword"
              className="w-64 pl-8"
              placeholder={t('pending.filterKeywordPlaceholder')}
              value={keyword}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setKeyword(event.target.value)
              }
            />
          </div>
        </div>
        <Badge variant="outline" className="font-mono text-xs text-muted-foreground">
          {t('pending.count', {
            filtered: filteredClusters.length,
            total: clusters.length,
          })}
        </Badge>
      </div>

      {/* 簇列表 */}
      {previewQuery.isLoading ? (
        <ClusterListSkeleton />
      ) : previewError ? (
        <div className="flex flex-col items-start gap-2 rounded-3xl border border-destructive/40 p-6 text-sm text-destructive">
          {previewError}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void previewQuery.refetch()}
          >
            {t('common:retry')}
          </Button>
        </div>
      ) : filteredClusters.length === 0 ? (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {clusters.length === 0
            ? t('pending.emptyAll')
            : t('pending.emptyFiltered')}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filteredClusters.map((cluster: EntityMergePreviewCluster) => (
            <MergeClusterRow
              key={cluster.canonical}
              bankId={bankId}
              cluster={cluster}
              selected={selected.includes(cluster.canonical)}
              onToggleSelected={toggleSelected}
              onDismiss={(target: EntityMergePreviewCluster) =>
                setDismissTargets([target])
              }
              onDetailLoaded={handleDetailLoaded}
            />
          ))}
        </div>
      )}

      {/* 底部固定操作条 */}
      {!previewQuery.isLoading && clusters.length > 0 && (
        <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-4 rounded-3xl border bg-card/95 p-4 backdrop-blur">
          <span className="font-mono text-xs text-muted-foreground">
            {t('pending.selected', { count: selected.length })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={selected.length === 0 || dismissMutation.isPending}
              onClick={() => setDismissTargets(selectedClusters)}
            >
              {t('notSame')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={selected.length === 0}
              onClick={() => setSelected([])}
            >
              {t('pending.clearSelection')}
            </Button>
            <Button
              disabled={selected.length === 0 || mergeMutation.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              {t('pending.mergeSelected')}
            </Button>
          </div>
        </div>
      )}

      <MergeConfirmDialog
        open={confirmOpen}
        clusters={selectedClusters}
        details={details}
        pending={mergeMutation.isPending}
        onOpenChange={setConfirmOpen}
        onConfirm={handleConfirmMerge}
      />

      <DismissClusterDialog
        open={dismissTargets !== null}
        clusters={dismissTargets ?? []}
        pending={dismissMutation.isPending}
        onOpenChange={(open: boolean) => {
          if (!open) setDismissTargets(null);
        }}
        onSubmit={handleDismissSubmit}
      />
    </div>
  );
};

export default EntityMergePendingTab;

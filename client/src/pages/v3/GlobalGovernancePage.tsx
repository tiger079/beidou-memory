import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CircleSlash,
  GitMerge,
  Layers,
  ListTodo,
  Scale,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import type {
  ConsolidationRun,
  ContradictionPairStatus,
  ContradictionPairView,
  EntityMergePreviewCluster,
  GlobalOverview,
  InvalidatedMemoryUnit,
  OverviewGovernance,
  PageResult,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import NoBankState from '@client/src/components/memory/NoBankState';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import { useBanks } from '@client/src/components/memory/BankContext';
import { bankHref } from '@client/src/components/memory/bank-views';
import { getGlobalOverview } from '@client/src/api/memory/overview';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import {
  consolidateBank,
  listConsolidationRuns,
  listContradictions,
  listInvalidated,
  previewEntityMerge,
  resolveContradiction,
  triggerContradictionScan,
} from '@client/src/api/memory/console';

const CONTRADICTION_STATUS_KEYS: Record<ContradictionPairStatus, string> = {
  pending: 'contradictionStatus.pending',
  keep_a: 'contradictionStatus.keep_a',
  keep_b: 'contradictionStatus.keep_b',
  dismissed: 'contradictionStatus.dismissed',
};

const SummaryCard = ({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: number | null;
  hint: string;
  icon: LucideIcon;
}) => (
  <div className="bd-card flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>{label}</span>
      <Icon className="h-4 w-4" aria-hidden />
    </div>
    <div className="font-mono text-2xl font-semibold tabular-nums text-foreground">
      {value === null ? '—' : value}
    </div>
    <div className="text-xs text-muted-foreground">{hint}</div>
  </div>
);

const RowSkeleton = ({ rows = 4 }: { rows?: number }) => (
  <div className="flex flex-col gap-2">
    {Array.from({ length: rows }).map((_, index) => (
      <Skeleton key={index} className="h-12 w-full rounded-xl" />
    ))}
  </div>
);

const InlineError = ({ message, onRetry }: { message: string; onRetry: () => void }) => {
  const { t } = useTranslation('governance');
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
};

/** 巩固分诊 tab：最近运行 + 失效记忆概览 + 手动运行 */
const ConsolidationTab = ({ bankId }: { bankId: string }) => {
  const { t } = useTranslation('governance');
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);

  const runs = useQuery<PageResult<ConsolidationRun>>({
    queryKey: ['gov-runs', bankId],
    queryFn: () => listConsolidationRuns({ bankId, page: 1, pageSize: 6 }),
  });
  const invalidated = useQuery<PageResult<InvalidatedMemoryUnit>>({
    queryKey: ['gov-invalidated', bankId],
    queryFn: () => listInvalidated({ bankId, page: 1, pageSize: 1 }),
  });
  const run = useMutation({
    mutationFn: () => consolidateBank({ bankId, limit: 40 }),
    retry: false,
    onSuccess: (result) => {
      setNotice(
        t('consolidation.success', {
          candidates: result.candidates,
          merged: result.merged,
          invalidated: result.invalidated,
        }),
      );
      void queryClient.invalidateQueries({ queryKey: ['gov-runs', bankId] });
      void queryClient.invalidateQueries({ queryKey: ['gov-invalidated', bankId] });
    },
    onError: (error: unknown) => {
      setNotice(getErrorMessage(error, t('consolidation.failed')));
    },
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4">
        <span className="font-mono text-xs text-muted-foreground">
          {t('consolidation.invalidatedCount', { total: invalidated.data?.total ?? '—' })}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="gap-1">
            <Link to={bankHref(bankId, 'consolidation')}>
              {t('consolidation.openInBank')}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
          <Button size="sm" onClick={() => run.mutate()} disabled={run.isPending}>
            <Layers className="h-4 w-4" aria-hidden />
            {run.isPending ? t('consolidation.running') : t('consolidation.run')}
          </Button>
        </div>
      </div>
      {notice !== null && (
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {runs.isPending ? (
        <RowSkeleton />
      ) : runs.isError ? (
        <InlineError
          message={getErrorMessage(runs.error, t('consolidation.runsLoadFailed'))}
          onRetry={() => void runs.refetch()}
        />
      ) : (runs.data?.items.length ?? 0) === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {t('consolidation.empty')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card px-4">
          {runs.data?.items.map((item: ConsolidationRun) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                {t('consolidation.runRow', {
                  candidates: item.candidates,
                  merged: item.merged,
                  invalidated: item.invalidated,
                })}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {formatDateTime(item.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** 一致性巡检 tab：数量 + 触发扫描 */
const ScanTab = ({ bankId }: { bankId: string }) => {
  const { t } = useTranslation('governance');
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const pairs = useQuery<PageResult<ContradictionPairView>>({
    queryKey: ['gov-pairs-all', bankId],
    queryFn: () => listContradictions({ bankId, page: 1, pageSize: 5 }),
  });
  const scan = useMutation({
    mutationFn: () => triggerContradictionScan(bankId),
    retry: false,
    onSuccess: (result) => {
      setNotice(
        result.skipped
          ? t('scan.skipped')
          : t('scan.success', {
              prescreened: result.pairsPrescreened,
              judged: result.pairsJudged,
              found: result.contradictionsFound,
            }),
      );
      void queryClient.invalidateQueries({ queryKey: ['gov-pairs-all', bankId] });
      void queryClient.invalidateQueries({ queryKey: ['gov-pending', bankId] });
    },
    onError: (error: unknown) => {
      setNotice(getErrorMessage(error, t('scan.failed')));
    },
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
        <Scale className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span className="text-sm text-muted-foreground">
          {t('scan.description')}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="gap-1">
            <Link to={bankHref(bankId, 'contradictions')}>
              {t('scan.viewAll')}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
          <Button size="sm" onClick={() => scan.mutate()} disabled={scan.isPending}>
            <ShieldAlert className="h-4 w-4" aria-hidden />
            {scan.isPending ? t('scan.running') : t('scan.run')}
          </Button>
        </div>
      </div>
      {notice !== null && (
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {pairs.isPending ? (
        <RowSkeleton rows={2} />
      ) : pairs.isError ? (
        <InlineError
          message={getErrorMessage(pairs.error, t('scan.pairsLoadFailed'))}
          onRetry={() => void pairs.refetch()}
        />
      ) : (
        <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          {t('scan.summary', { total: pairs.data?.total ?? 0 })}
        </p>
      )}
    </div>
  );
};

/** 矛盾裁决 tab：待裁决列表 + 三态裁决 */
const ResolveTab = ({ bankId }: { bankId: string }) => {
  const { t } = useTranslation('governance');
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const pending = useQuery<PageResult<ContradictionPairView>>({
    queryKey: ['gov-pending', bankId],
    queryFn: () => listContradictions({ bankId, status: 'pending', page: 1, pageSize: 5 }),
  });
  const resolve = useMutation({
    mutationFn: (input: { pairId: string; action: 'keep_a' | 'keep_b' | 'dismiss' }) =>
      resolveContradiction(bankId, input.pairId, input.action),
    retry: false,
    onSuccess: () => {
      setNotice(t('resolve.success'));
      void queryClient.invalidateQueries({ queryKey: ['gov-pending', bankId] });
      void queryClient.invalidateQueries({ queryKey: ['gov-pairs-all', bankId] });
    },
    onError: (error: unknown) => {
      setNotice(getErrorMessage(error, t('resolve.failed')));
    },
  });

  return (
    <div className="flex flex-col gap-3">
      {notice !== null && (
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {pending.isPending ? (
        <RowSkeleton rows={3} />
      ) : pending.isError ? (
        <InlineError
          message={getErrorMessage(pending.error, t('resolve.pendingLoadFailed'))}
          onRetry={() => void pending.refetch()}
        />
      ) : (pending.data?.items.length ?? 0) === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {t('resolve.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {pending.data?.items.map((pair: ContradictionPairView) => (
            <li
              key={pair.id}
              className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">{t(CONTRADICTION_STATUS_KEYS[pair.status])}</Badge>
                <span className="font-mono">{formatDateTime(pair.createdAt)}</span>
              </div>
              <div className="grid gap-2 lg:grid-cols-2">
                <p className="rounded-lg border border-dashed border-border bg-background/40 p-2 text-sm">
                  <span className="mr-1 font-mono text-xs text-muted-foreground">A</span>
                  {pair.sideAExcerpt}
                </p>
                <p className="rounded-lg border border-dashed border-border bg-background/40 p-2 text-sm">
                  <span className="mr-1 font-mono text-xs text-muted-foreground">B</span>
                  {pair.sideBExcerpt}
                </p>
              </div>
              {pair.llmReason && (
                <p className="text-xs text-muted-foreground">
                  {t('resolve.reason', { reason: pair.llmReason })}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ pairId: pair.id, action: 'keep_a' })}
                >
                  {t('resolve.keepA')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ pairId: pair.id, action: 'keep_b' })}
                >
                  {t('resolve.keepB')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ pairId: pair.id, action: 'dismiss' })}
                >
                  {t('resolve.dismiss')}
                </Button>
                <Button asChild size="sm" variant="ghost" className="ml-auto gap-1">
                  <Link to={bankHref(bankId, 'contradictions')}>
                    {t('resolve.viewCompare')}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** 实体合并 tab：候选预览 + 深链 */
const MergeTab = ({ bankId }: { bankId: string }) => {
  const { t } = useTranslation('governance');
  const preview = useQuery({
    queryKey: ['gov-merge-preview', bankId],
    queryFn: () => previewEntityMerge(bankId),
    retry: false,
  });
  const clusters: EntityMergePreviewCluster[] = Array.isArray(preview.data?.clusters)
    ? preview.data.clusters
    : [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4">
        <span className="text-sm text-muted-foreground">
          {t('merge.description')}
        </span>
        <Button asChild size="sm" className="ml-auto gap-1">
          <Link to={bankHref(bankId, 'entity-merge')}>
            {t('merge.openWorkbench')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </Button>
      </div>
      {preview.isPending ? (
        <RowSkeleton rows={3} />
      ) : preview.isError ? (
        <InlineError
          message={getErrorMessage(preview.error, t('merge.previewLoadFailed'))}
          onRetry={() => void preview.refetch()}
        />
      ) : clusters.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {t('merge.empty')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card px-4">
          {clusters.slice(0, 6).map((cluster: EntityMergePreviewCluster) => (
            <li key={cluster.canonical} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
              <GitMerge className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{cluster.canonical}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {t('merge.clusterRow', {
                  variants: cluster.variants.length,
                  rows: cluster.affectedRows,
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** 全局治理：摘要卡 + 四个治理 tab（巩固 / 巡检 / 裁决 / 合并） */
const GlobalGovernancePage = () => {
  const { t } = useTranslation('governance');
  const { selectedBank, selectedBankId } = useBanks();
  const overview = useQuery<GlobalOverview>({
    queryKey: ['governance-global-overview'],
    queryFn: () => getGlobalOverview(),
  });
  const governance: OverviewGovernance | undefined = overview.data?.governance;
  const noBanks: boolean = overview.data !== undefined && overview.data.totals.banks === 0;

  return (
    <PageShell
      title={t('title')}
      description={t('description', { bank: selectedBank?.name ?? t('currentBank') })}
    >
      {overview.isError && (
        <InlineError
          message={getErrorMessage(overview.error, t('overviewLoadFailed'))}
          onRetry={() => void overview.refetch()}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label={t('summary.pendingContradictions')}
          value={governance ? governance.contradictionsPending : null}
          hint={t('summary.pendingContradictionsHint')}
          icon={ShieldAlert}
        />
        <SummaryCard
          label={t('summary.invalidated')}
          value={governance ? governance.invalidatedActive : null}
          hint={t('summary.invalidatedHint')}
          icon={CircleSlash}
        />
        <SummaryCard
          label={t('summary.degradedOrFailed')}
          value={governance ? governance.degradedAudits + governance.failedAudits : null}
          hint={
            governance
              ? t('summary.degradedOrFailedHint', {
                  degraded: governance.degradedAudits,
                  failed: governance.failedAudits,
                })
              : t('summary.degradedOrFailedFallback')
          }
          icon={ListTodo}
        />
        <SummaryCard
          label={t('summary.skillCandidates')}
          value={overview.data ? overview.data.totals.skillCandidatesPending : null}
          hint={t('summary.skillCandidatesHint')}
          icon={Layers}
        />
      </div>

      {noBanks ? (
        <NoBankState
          title={t('noBank.title')}
          description={t('noBank.description')}
        />
      ) : (
        <Tabs defaultValue="consolidation" className="flex flex-col gap-3">
          <TabsList>
            <TabsTrigger value="consolidation">{t('tabs.consolidation')}</TabsTrigger>
            <TabsTrigger value="scan">{t('tabs.scan')}</TabsTrigger>
            <TabsTrigger value="resolve">{t('tabs.resolve')}</TabsTrigger>
            <TabsTrigger value="merge">{t('tabs.merge')}</TabsTrigger>
          </TabsList>
          <TabsContent value="consolidation">
            <ConsolidationTab bankId={selectedBankId} />
          </TabsContent>
          <TabsContent value="scan">
            <ScanTab bankId={selectedBankId} />
          </TabsContent>
          <TabsContent value="resolve">
            <ResolveTab bankId={selectedBankId} />
          </TabsContent>
          <TabsContent value="merge">
            <MergeTab bankId={selectedBankId} />
          </TabsContent>
        </Tabs>
      )}
    </PageShell>
  );
};

export default GlobalGovernancePage;

import { useState } from 'react';
import { Link } from 'react-router-dom';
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
  ContradictionPairView,
  EntityMergePreviewCluster,
  GlobalOverview,
  InvalidatedMemoryUnit,
  OverviewGovernance,
  PageResult,
} from '@shared/api.interface';
import { CONTRADICTION_PAIR_STATUS_LABELS } from '@shared/api.interface';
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

const InlineError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
    <span className="min-w-0 flex-1 break-words">{message}</span>
    <Button variant="outline" size="sm" onClick={onRetry}>
      重试
    </Button>
  </div>
);

/** 巩固分诊 tab：最近运行 + 失效记忆概览 + 手动运行 */
const ConsolidationTab = ({ bankId }: { bankId: string }) => {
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
        `巩固完成：候选 ${result.candidates}，合并 ${result.merged}，撤回 ${result.invalidated}。`,
      );
      void queryClient.invalidateQueries({ queryKey: ['gov-runs', bankId] });
      void queryClient.invalidateQueries({ queryKey: ['gov-invalidated', bankId] });
    },
    onError: (error: unknown) => {
      setNotice(getErrorMessage(error, '巩固运行失败，请稍后重试。'));
    },
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4">
        <span className="font-mono text-xs text-muted-foreground">
          失效记忆 {invalidated.data?.total ?? '—'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="gap-1">
            <Link to={bankHref(bankId, 'consolidation')}>
              进入库内巩固分诊
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
          <Button size="sm" onClick={() => run.mutate()} disabled={run.isPending}>
            <Layers className="h-4 w-4" aria-hidden />
            {run.isPending ? '巩固中…' : '运行巩固'}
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
          message={getErrorMessage(runs.error, '巩固运行记录加载失败。')}
          onRetry={() => void runs.refetch()}
        />
      ) : (runs.data?.items.length ?? 0) === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          这个库还没有巩固运行记录。首次运行后，候选数、合并数与撤回数会显示在这里。
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card px-4">
          {runs.data?.items.map((item: ConsolidationRun) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                候选 {item.candidates} · 合并 {item.merged} · 撤回 {item.invalidated}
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
          ? '巡检跳过：候选池不足，先积累更多事实再运行。'
          : `巡检完成：预筛 ${result.pairsPrescreened} 对，判定 ${result.pairsJudged} 对，发现矛盾 ${result.contradictionsFound} 对。`,
      );
      void queryClient.invalidateQueries({ queryKey: ['gov-pairs-all', bankId] });
      void queryClient.invalidateQueries({ queryKey: ['gov-pending', bankId] });
    },
    onError: (error: unknown) => {
      setNotice(getErrorMessage(error, '巡检失败，请稍后重试。'));
    },
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
        <Scale className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span className="text-sm text-muted-foreground">
          对 90 天窗口内的事实做相似预筛，再交给模型判定是否互相冲突。巡检只新增候选，不删除、不改写记忆。
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="gap-1">
            <Link to={bankHref(bankId, 'contradictions')}>
              查看全部
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
          <Button size="sm" onClick={() => scan.mutate()} disabled={scan.isPending}>
            <ShieldAlert className="h-4 w-4" aria-hidden />
            {scan.isPending ? '巡检中…' : '立即巡检'}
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
          message={getErrorMessage(pairs.error, '矛盾对加载失败。')}
          onRetry={() => void pairs.refetch()}
        />
      ) : (
        <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          当前库共 {pairs.data?.total ?? 0} 对记录，其中待裁决见「矛盾裁决」页签。
        </p>
      )}
    </div>
  );
};

/** 矛盾裁决 tab：待裁决列表 + 三态裁决 */
const ResolveTab = ({ bankId }: { bankId: string }) => {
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
      setNotice('裁决已保存：保留侧写入信念账本，另一侧标记为被取代。');
      void queryClient.invalidateQueries({ queryKey: ['gov-pending', bankId] });
      void queryClient.invalidateQueries({ queryKey: ['gov-pairs-all', bankId] });
    },
    onError: (error: unknown) => {
      setNotice(getErrorMessage(error, '裁决失败，请稍后重试。'));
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
          message={getErrorMessage(pending.error, '待裁决矛盾加载失败。')}
          onRetry={() => void pending.refetch()}
        />
      ) : (pending.data?.items.length ?? 0) === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          当前没有待裁决的矛盾对。可先在「一致性巡检」页签运行一次巡检。
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {pending.data?.items.map((pair: ContradictionPairView) => (
            <li
              key={pair.id}
              className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">{CONTRADICTION_PAIR_STATUS_LABELS[pair.status]}</Badge>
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
                <p className="text-xs text-muted-foreground">模型理由：{pair.llmReason}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ pairId: pair.id, action: 'keep_a' })}
                >
                  保留 A
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ pairId: pair.id, action: 'keep_b' })}
                >
                  保留 B
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ pairId: pair.id, action: 'dismiss' })}
                >
                  不是矛盾
                </Button>
                <Button asChild size="sm" variant="ghost" className="ml-auto gap-1">
                  <Link to={bankHref(bankId, 'contradictions')}>
                    查看对照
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
          写入期只做精确匹配，变体簇需要人工核验后合并；合并会改写关系端点与记忆实体标注。
        </span>
        <Button asChild size="sm" className="ml-auto gap-1">
          <Link to={bankHref(bankId, 'entity-merge')}>
            进入实体合并工作台
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </Button>
      </div>
      {preview.isPending ? (
        <RowSkeleton rows={3} />
      ) : preview.isError ? (
        <InlineError
          message={getErrorMessage(preview.error, '实体合并候选加载失败。')}
          onRetry={() => void preview.refetch()}
        />
      ) : clusters.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          当前没有待处理的合并簇。
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card px-4">
          {clusters.slice(0, 6).map((cluster: EntityMergePreviewCluster) => (
            <li key={cluster.canonical} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
              <GitMerge className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{cluster.canonical}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {cluster.variants.length} 变体 · {cluster.affectedRows} 行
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
  const { selectedBank, selectedBankId } = useBanks();
  const overview = useQuery<GlobalOverview>({
    queryKey: ['governance-global-overview'],
    queryFn: () => getGlobalOverview(),
  });
  const governance: OverviewGovernance | undefined = overview.data?.governance;
  const noBanks: boolean = overview.data !== undefined && overview.data.totals.banks === 0;

  return (
    <PageShell
      title="治理"
      description={`${selectedBank?.name ?? '当前库'}的巩固、巡检、矛盾裁决与实体合并；切换顶部记忆库可处理其它库。`}
    >
      {overview.isError && (
        <InlineError
          message={getErrorMessage(overview.error, '全局总览加载失败。')}
          onRetry={() => void overview.refetch()}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="待裁决矛盾"
          value={governance ? governance.contradictionsPending : null}
          hint="pending 矛盾对"
          icon={ShieldAlert}
        />
        <SummaryCard
          label="失效记忆"
          value={governance ? governance.invalidatedActive : null}
          hint="未还原的存档条目"
          icon={CircleSlash}
        />
        <SummaryCard
          label="降级或失败写入"
          value={governance ? governance.degradedAudits + governance.failedAudits : null}
          hint={governance ? `降级 ${governance.degradedAudits} · 失败 ${governance.failedAudits}` : '写入审计异常行'}
          icon={ListTodo}
        />
        <SummaryCard
          label="技能卡候选"
          value={overview.data ? overview.data.totals.skillCandidatesPending : null}
          hint="待评审 pending 候选"
          icon={Layers}
        />
      </div>

      {noBanks ? (
        <NoBankState
          title="还没有记忆库，治理暂时没有对象"
          description="巩固分诊、一致性巡检、矛盾裁决与实体合并都按库执行：接入第一个智能体后会自动建库，四个治理页签随后可用。"
        />
      ) : (
        <Tabs defaultValue="consolidation" className="flex flex-col gap-3">
          <TabsList>
            <TabsTrigger value="consolidation">巩固分诊</TabsTrigger>
            <TabsTrigger value="scan">一致性巡检</TabsTrigger>
            <TabsTrigger value="resolve">矛盾裁决</TabsTrigger>
            <TabsTrigger value="merge">实体合并</TabsTrigger>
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

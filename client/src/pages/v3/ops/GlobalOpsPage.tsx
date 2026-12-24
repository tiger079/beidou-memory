import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, ArrowRight, RefreshCw } from 'lucide-react';
import type {
  BankUsage,
  GlobalOverview,
  LinkFamilyCount,
  LinkStatsResponse,
  MetricsOverview,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import NoBankState from '@client/src/components/memory/NoBankState';
import TrendChart from '@client/src/components/memory/overview/TrendChart';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { getGlobalOverview } from '@client/src/api/memory/overview';
import { getLinkStats, getMetricsOverview } from '@client/src/api/memory/console';
import { formatDateTime } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';

const compact = (value: number): string =>
  new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

const FAMILIES: { key: string; label: string }[] = [
  { key: 'temporal', label: '时序' },
  { key: 'semantic', label: '语义' },
  { key: 'entity', label: '实体' },
  { key: 'causal', label: '因果' },
];

const formatMs = (value?: number): string =>
  typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)} ms` : '—';

const SummaryCard = ({ label, value, hint }: { label: string; value: string; hint: string }) => (
  <div className="bd-card rounded-2xl border border-border bg-card p-4">
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">{value}</div>
    <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{hint}</div>
  </div>
);

const GlobalOpsPage = () => {
  const overview = useQuery<GlobalOverview>({
    queryKey: ['v3-ops-overview'],
    queryFn: () => getGlobalOverview(14),
  });
  const metrics = useQuery<MetricsOverview>({
    queryKey: ['v3-ops-metrics'],
    queryFn: () => getMetricsOverview(7),
  });
  const linkStats = useQuery<LinkStatsResponse[]>({
    queryKey: ['v3-ops-link-stats', overview.data?.banks.map((bank: BankUsage) => bank.bankId)],
    enabled: overview.isSuccess,
    queryFn: async (): Promise<LinkStatsResponse[]> => {
      const banks: BankUsage[] = overview.data?.banks ?? [];
      return Promise.all(banks.map((bank: BankUsage) => getLinkStats(bank.bankId)));
    },
  });

  const totals = overview.data?.totals;
  const memoryTotal: number = totals
    ? totals.worldFacts + totals.experiences + totals.observations + totals.mentalModels
    : 0;
  const banks: BankUsage[] = overview.data?.banks ?? [];

  const linkSummary = useMemo(() => {
    const family: Record<string, number> = {
      temporal: 0,
      semantic: 0,
      entity: 0,
      causal: 0,
    };
    let unitLinks = 0;
    let memory = 0;
    let linked = 0;
    (linkStats.data ?? []).forEach((stats: LinkStatsResponse) => {
      unitLinks += stats.unitLinkTotal;
      memory += stats.memoryTotal;
      linked += stats.linkedMemories;
      (stats.byFamily ?? []).forEach((row: LinkFamilyCount) => {
        if (family[row.family] !== undefined) family[row.family] += row.count;
      });
    });
    return {
      family,
      unitLinks,
      memory,
      linked,
      coverage: memory > 0 ? Math.round((linked / memory) * 1000) / 10 : 0,
    };
  }, [linkStats.data]);

  const errorMessage: string = overview.isError
    ? getErrorMessage(overview.error, '加载全局总览失败')
    : metrics.isError
      ? getErrorMessage(metrics.error, '加载计量概览失败')
      : linkStats.isError
        ? getErrorMessage(linkStats.error, '加载链接层统计失败')
        : '';
  const loading = overview.isPending || metrics.isPending;
  const noBanks: boolean = overview.isSuccess && (overview.data?.totals.banks ?? 0) === 0;

  const refetchAll = (): void => {
    void overview.refetch();
    void metrics.refetch();
    void linkStats.refetch();
  };

  const coverageLow: boolean = linkSummary.coverage > 0 && linkSummary.coverage < 90;

  return (
    <PageShell
      title="运维与体量"
      description="跨库体量、近 14 天新增曲线、模型调用延迟与链接覆盖率；周任务按这些数字做判断。"
      icon={Activity}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className={
              coverageLow
                ? 'border-warning/40 bg-warning/10 text-warning'
                : 'border-success/40 bg-success/10 text-success'
            }
          >
            链接覆盖率 {linkSummary.coverage}%
          </Badge>
          <Button variant="outline" size="sm" onClick={refetchAll} disabled={loading}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            刷新
          </Button>
        </div>
      }
    >
      {noBanks && (
        <NoBankState
          title="还没有记忆库，运维与体量暂无数据"
          description="体量、趋势、计量与链接覆盖率都按库汇总：接入第一个智能体后会自动建库，这里随后出现真实数字。"
        />
      )}

      {errorMessage.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="min-w-0 break-words text-destructive">{errorMessage}</span>
          <Button variant="outline" size="sm" onClick={refetchAll}>
            重试
          </Button>
        </div>
      )}

      {loading && !overview.data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-ai-section-type="card-stat">
            <SummaryCard
              label="四网络总条数"
              value={compact(memoryTotal)}
              hint={`事实 ${compact(totals?.worldFacts ?? 0)} · 经验 ${compact(
                totals?.experiences ?? 0,
              )} · 观察 ${compact(totals?.observations ?? 0)} · 心智 ${compact(
                totals?.mentalModels ?? 0,
              )}`}
            />
            <SummaryCard
              label="实体 · 关系"
              value={`${compact(totals?.entities ?? 0)} / ${compact(totals?.relations ?? 0)}`}
              hint={`${totals?.banks ?? 0} 个库的全站图合计`}
            />
            <SummaryCard
              label="技能卡"
              value={String(totals?.skillCards ?? 0)}
              hint={`${totals?.skillCandidatesPending ?? 0} 张候选待评审`}
            />
            <SummaryCard
              label="待裁决矛盾"
              value={String(overview.data?.governance.contradictionsPending ?? 0)}
              hint={`失效未还原 ${overview.data?.governance.invalidatedActive ?? 0} 条`}
            />
          </div>

          {overview.data?.daily && (
            <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
              <TrendChart
                stats={overview.data.daily}
                title="近 14 天新增趋势"
                caption="跨库聚合"
              />
            </section>
          )}

          <section className="bd-card overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-base font-medium text-foreground">各库体量</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  按库汇总四网络、实体与最近写入；点击库名进入库内概览
                </p>
              </div>
              <span className="font-mono text-xs text-muted-foreground">{banks.length} 个库</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                    {['库名', '智能体', '事实', '经验', '观察', '心智', '实体', '最近写入'].map(
                      (label: string) => (
                        <th key={label} scope="col" className="py-2.5 pl-4 pr-3 font-medium last:pr-4">
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {banks.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-xs text-muted-foreground">
                        暂无体量数据。
                      </td>
                    </tr>
                  ) : (
                    banks.map((bank: BankUsage) => (
                      <tr key={bank.bankId} className="border-b border-border/60 last:border-0 hover:bg-accent/40">
                        <td className="py-2.5 pl-4 pr-3">
                          <Link
                            to={`/banks/${bank.bankId}?view=home`}
                            className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                          >
                            {bank.bankName}
                          </Link>
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {bank.agentName ?? '—'}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-xs">{bank.facts}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-xs">{bank.experiences}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-xs">{bank.observations}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-xs">{bank.mentalModels}</td>
                        <td className="py-2.5 pr-3 text-right font-mono text-xs">{bank.entities}</td>
                        <td className="py-2.5 pl-3 pr-4 font-mono text-xs text-muted-foreground">
                          {bank.lastWriteAt ? formatDateTime(bank.lastWriteAt) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-medium text-foreground">模型调用计量</h2>
                <span className="text-xs text-muted-foreground">近 7 天</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                {[
                  ['调用次数', compact(metrics.data?.totals.calls ?? 0)],
                  ['Prompt tokens', compact(metrics.data?.totals.promptTokens ?? 0)],
                  ['Completion tokens', compact(metrics.data?.totals.completionTokens ?? 0)],
                  ['门槛跳过', String(metrics.data?.totals.thresholdSkipped ?? 0)],
                  ['Recall p50', formatMs(metrics.data?.p50RecallMs)],
                  ['Recall p95', formatMs(metrics.data?.p95RecallMs)],
                ].map(([label, value]: string[]) => (
                  <div key={label} className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                    <div className="text-xs text-muted-foreground">{label}</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-foreground">{value}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/40 p-3 text-xs">
                <span className="text-muted-foreground">写入队列：在途</span>
                <span className="font-mono text-foreground">
                  {metrics.data?.retainQueue.inflight ?? 0} · 滞留{' '}
                  {metrics.data?.retainQueue.stale ?? 0}
                </span>
              </div>
            </section>

            <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-medium text-foreground">链接层</h2>
                <Badge
                  variant="outline"
                  className={
                    coverageLow
                      ? 'border-warning/40 bg-warning/10 text-warning'
                      : 'border-border text-muted-foreground'
                  }
                >
                  覆盖率 {linkSummary.coverage}%
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                记忆级链接 {compact(linkSummary.unitLinks)} 条，已连接记忆{' '}
                {compact(linkSummary.linked)} / {compact(linkSummary.memory)}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {FAMILIES.map((family) => (
                  <div key={family.key} className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                    <div className="text-xs text-muted-foreground">{family.label}</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                      {linkSummary.family[family.key] > 0
                        ? compact(linkSummary.family[family.key])
                        : '未构建'}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>四族计数来自 memory_links；画布边仍是 relations。</span>
                <Button asChild variant="ghost" size="sm" className="h-auto px-0 text-xs underline">
                  <Link to="/operations">
                    看建边运行
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
              </div>
            </section>
          </div>
        </>
      )}
    </PageShell>
  );
};

export default GlobalOpsPage;

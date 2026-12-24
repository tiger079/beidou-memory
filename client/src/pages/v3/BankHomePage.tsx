import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Compass,
  Fingerprint,
  GitBranch,
  ListChecks,
  ScrollText,
} from 'lucide-react';
import type { BankOverview, OverviewGovernance } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import StatCard from '@client/src/components/memory/StatCard';
import TrendChart from '@client/src/components/memory/overview/TrendChart';
import { RecentAudits } from '@client/src/components/memory/overview/RecentActivity';
import { useBanks } from '@client/src/components/memory/BankContext';
import { bankHref } from '@client/src/components/memory/bank-views';
import type { BankView } from '@client/src/components/memory/bank-views';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Button } from '@client/src/components/ui/button';
import { getBankOverview } from '@client/src/api/memory/overview';

const NETWORK_STATS: { key: 'worldFacts' | 'experiences' | 'observations'; label: string }[] = [
  { key: 'worldFacts', label: '世界事实' },
  { key: 'experiences', label: '经验' },
  { key: 'observations', label: '观察' },
];

const SECONDARY_STATS: {
  key: 'entities' | 'relations' | 'mentalModels' | 'skillCards' | 'documents';
  label: string;
}[] = [
  { key: 'entities', label: '实体' },
  { key: 'relations', label: '关系' },
  { key: 'mentalModels', label: '心智模型' },
  { key: 'skillCards', label: '技能卡' },
  { key: 'documents', label: '文档' },
];

const VOLUME_STATS: {
  key: keyof BankOverview['totals'];
  label: string;
}[] = [
  { key: 'worldFacts', label: '事实' },
  { key: 'experiences', label: '经验' },
  { key: 'observations', label: '观察' },
  { key: 'mentalModels', label: '心智模型' },
  { key: 'entities', label: '实体' },
  { key: 'relations', label: '关系' },
  { key: 'skillCards', label: '技能卡' },
];

const RECALL_CHANNELS: string[] = ['关键词', '实体', '时间', '向量', 'BM25', '图扩散'];

const GOVERNANCE_ITEMS: {
  key: keyof OverviewGovernance;
  label: string;
  view: BankView;
}[] = [
  { key: 'contradictionsPending', label: '待裁决矛盾', view: 'contradictions' },
  { key: 'invalidatedActive', label: '失效记忆', view: 'consolidation' },
  { key: 'degradedAudits', label: '降级写入', view: 'audit' },
  { key: 'failedAudits', label: '失败写入', view: 'audit' },
];

const HomeSkeleton = () => (
  <div className="flex flex-col gap-4">
    <div className="grid gap-4 xl:grid-cols-3">
      <Skeleton className="h-[390px] rounded-3xl xl:col-span-2" />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-[190px] rounded-3xl" />
        <Skeleton className="h-[180px] rounded-3xl" />
      </div>
    </div>
    <Skeleton className="h-64 rounded-3xl" />
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
      {Array.from({ length: 7 }).map((_item: unknown, index: number) => (
        <Skeleton key={index} className="h-28 rounded-3xl" />
      ))}
    </div>
  </div>
);

const BankHomePage = () => {
  const { banks, selectedBank, loading } = useBanks();
  const bankId: string = selectedBank?.id ?? '';

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['memory', 'bank-overview', bankId],
    queryFn: () => getBankOverview(bankId, 14),
    enabled: bankId.length > 0,
    staleTime: 60_000,
  });

  const description: string = selectedBank
    ? `${selectedBank.name} 的三张网络、六路召回与治理待办`
    : '三张网络、六路召回与治理待办';

  const body = (() => {
    if (loading && banks.length === 0) return <HomeSkeleton />;

    if (banks.length === 0) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">
            还没有记忆库。记忆库随智能体注册创建，先去注册一个智能体。
          </p>
          <Button asChild variant="outline">
            <Link to="/agents" className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4" aria-hidden />
              去注册智能体
            </Link>
          </Button>
        </div>
      );
    }

    if (selectedBank === null) {
      return (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          请先在顶部选择记忆库。
        </div>
      );
    }

    if (isLoading) return <HomeSkeleton />;

    if (isError || !data) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">概览加载失败，请稍后重试。</p>
          <Button variant="outline" onClick={() => void refetch()}>
            重试
          </Button>
        </div>
      );
    }

    const overview: BankOverview = data;
    const governanceTotal: number =
      overview.governance.contradictionsPending +
      overview.governance.invalidatedActive +
      overview.governance.degradedAudits +
      overview.governance.failedAudits;
    const recentRuns = overview.recentRuns.slice(0, 5);

    return (
      <>
        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="rounded-3xl xl:col-span-2">
            <CardContent className="flex h-full flex-col gap-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-medium text-foreground">本库概览</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    三张记忆网络、六路召回与库内体量
                  </p>
                </div>
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <Link to={bankHref(selectedBank.id, 'entities')}>
                    <GitBranch className="h-3.5 w-3.5" aria-hidden />
                    看星座图
                  </Link>
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {NETWORK_STATS.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5"
                  >
                    <p className="text-xs text-muted-foreground">{item.label}</p>
                    <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                      {overview.totals[item.key].toLocaleString('zh-CN')}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {SECONDARY_STATS.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 px-3 py-2"
                  >
                    <span className="text-xs text-muted-foreground">{item.label}</span>
                    <span className="font-mono text-sm tabular-nums text-foreground">
                      {overview.totals[item.key].toLocaleString('zh-CN')}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-4">
                <span className="mr-1 text-xs text-muted-foreground">六路召回</span>
                {RECALL_CHANNELS.map((channel: string) => (
                  <span
                    key={channel}
                    className="rounded-md border border-border/70 bg-background/40 px-2 py-1 text-xs text-muted-foreground"
                  >
                    {channel}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-4">
            <Card className="rounded-3xl">
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-medium text-foreground">治理待办</h2>
                  <span className="font-mono text-xs text-muted-foreground">
                    合计 <span className="text-foreground">{governanceTotal}</span>
                  </span>
                </div>
                <ul className="mt-3 flex flex-col divide-y divide-border/60">
                  {GOVERNANCE_ITEMS.map((item) => {
                    const count: number = overview.governance[item.key];
                    return (
                      <li key={item.key}>
                        <Link
                          to={bankHref(selectedBank.id, item.view)}
                          className="flex items-center justify-between gap-3 py-2.5 transition-colors hover:text-primary"
                        >
                          <span className="text-sm">{item.label}</span>
                          <span
                            className={`font-mono text-sm tabular-nums ${
                              count > 0 ? 'text-[var(--bd-accent-soft)]' : 'text-muted-foreground'
                            }`}
                          >
                            {count}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>

            <Card className="flex-1 rounded-3xl">
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-medium text-foreground">最近运行</h2>
                  <Button asChild variant="ghost" size="sm" className="gap-1 px-2">
                    <Link to={bankHref(selectedBank.id, 'consolidation')}>
                      全部
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </Button>
                </div>
                {recentRuns.length === 0 ? (
                  <p className="mt-3 text-xs text-muted-foreground">还没有巩固运行记录。</p>
                ) : (
                  <ul className="mt-2 flex flex-col divide-y divide-border/60">
                    {recentRuns.map((run) => (
                      <li key={run.id} className="flex flex-col gap-1 py-2.5">
                        <p className="font-mono text-xs">
                          候选 {run.candidates} · 合并 {run.merged} · 撤回 {run.invalidated}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {new Date(run.createdAt).toLocaleString('zh-CN', { hour12: false })}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        <Card className="bd-reveal rounded-3xl">
          <CardContent className="p-6">
            <TrendChart
              stats={overview.daily}
              title="近 14 天新增趋势"
              caption={selectedBank.name}
            />
          </CardContent>
        </Card>

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-medium text-foreground">记忆体量</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                七类对象的真实计数，取自库内总览
              </p>
            </div>
            <Button asChild variant="ghost" size="sm" className="gap-1">
              <Link to={bankHref(selectedBank.id, 'memories')}>
                <ListChecks className="h-3.5 w-3.5" aria-hidden />
                看记忆数据
              </Link>
            </Button>
          </div>
          <div
            data-ai-section-type="card-stat"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7"
          >
            {VOLUME_STATS.map((item) => (
              <StatCard
                key={item.key}
                label={item.label}
                value={overview.totals[item.key].toLocaleString('zh-CN')}
                accent={item.key === 'worldFacts'}
              />
            ))}
          </div>
        </section>

        <Card className="bd-reveal rounded-3xl">
          <CardContent className="p-6">
            <RecentAudits audits={overview.recentAudits} />
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link
              to={bankHref(selectedBank.id, 'contradictions')}
              className="flex items-center gap-2"
            >
              <ScrollText className="h-4 w-4" aria-hidden />
              去裁决矛盾
            </Link>
          </Button>
        </div>
      </>
    );
  })();

  return (
    <PageShell title="概览" description={description} icon={Compass}>
      {body}
    </PageShell>
  );
};

export default BankHomePage;

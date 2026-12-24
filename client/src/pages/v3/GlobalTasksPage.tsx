import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import type {
  BankUsage,
  ConsolidationRun,
  GlobalOverview,
  MetricsOverview,
  RetainAudit,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import NoBankState from '@client/src/components/memory/NoBankState';
import AuditStatusBadge from '@client/src/components/memory/AuditStatusBadge';
import { bankHref } from '@client/src/components/memory/bank-views';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { getGlobalOverview } from '@client/src/api/memory/overview';
import { getMetricsOverview } from '@client/src/api/memory/console';
import { formatDateTime } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';

const OVERVIEW_DAYS = 14;
const METRICS_DAYS = 7;
const DIGEST_LIMIT = 80;

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const TableSkeleton = ({ cols, rows = 5 }: { cols: number; rows?: number }) => (
  <>
    {Array.from({ length: rows }).map((_, rowIndex: number) => (
      <tr key={rowIndex} className="border-b border-border/60 last:border-0">
        {Array.from({ length: cols }).map((__, colIndex: number) => (
          <td key={colIndex} className="py-2.5 pr-3">
            <Skeleton className="h-4 w-full" />
          </td>
        ))}
      </tr>
    ))}
  </>
);

const TableError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
    <span className="min-w-0 break-words text-destructive">{message}</span>
    <Button variant="outline" size="sm" onClick={onRetry}>
      重试
    </Button>
  </div>
);

const EmptyRow = ({ text }: { text: string }) => (
  <p className="rounded-xl border border-dashed border-border bg-background/40 px-4 py-6 text-center text-xs text-muted-foreground">
    {text}
  </p>
);

const TableHead = ({ columns }: { columns: string[] }) => (
  <thead>
    <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
      {columns.map((label: string) => (
        <th key={label} scope="col" className="py-2 pr-3 font-medium">
          {label}
        </th>
      ))}
    </tr>
  </thead>
);

interface SectionProps {
  title: string;
  hint: string;
  children: React.ReactNode;
}

const Section = ({ title, hint, children }: SectionProps) => (
  <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="mb-3">
      <h2 className="text-base font-medium text-foreground">{title}</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
    </div>
    {children}
  </section>
);

interface MetricCardProps {
  label: string;
  hint: string;
  value: number | undefined;
  loading: boolean;
}

const MetricCard = ({ label, hint, value, loading }: MetricCardProps) => (
  <div className="bd-card rounded-2xl border border-border bg-card p-4">
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    {loading ? (
      <Skeleton className="mt-2 h-8 w-16" />
    ) : (
      <div className="mt-2 font-mono text-2xl font-semibold">{value ?? '—'}</div>
    )}
    <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
  </div>
);

const GlobalTasksPage = () => {
  const overview = useQuery<GlobalOverview>({
    queryKey: ['global-tasks-overview'],
    queryFn: () => getGlobalOverview(OVERVIEW_DAYS),
  });
  const metrics = useQuery<MetricsOverview>({
    queryKey: ['global-tasks-metrics'],
    queryFn: () => getMetricsOverview(METRICS_DAYS),
  });

  const bankNameById = useMemo(() => {
    const map: Map<string, string> = new Map();
    (overview.data?.banks ?? []).forEach((bank: BankUsage) => {
      map.set(bank.bankId, bank.bankName);
    });
    return map;
  }, [overview.data]);

  const retryAll = (): void => {
    void overview.refetch();
    void metrics.refetch();
  };

  let errorMessage: string = '';
  if (overview.isError) {
    errorMessage = getErrorMessage(overview.error, '加载全局总览失败');
  } else if (metrics.isError) {
    errorMessage = getErrorMessage(metrics.error, '加载计量概览失败');
  }

  const audits: RetainAudit[] = overview.data?.recentAudits ?? [];
  const runs: ConsolidationRun[] = overview.data?.recentRuns ?? [];
  const banks: BankUsage[] = overview.data?.banks ?? [];

  const noBanks: boolean =
    overview.data !== undefined && overview.data.totals.banks === 0;

  return (
    <PageShell
      title="任务中心"
      description="跨库的写入队列、最近写入与后台运行。"
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/audit">
            全部写入审计
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Button>
      }
    >
      {noBanks && (
        <NoBankState
          title="还没有记忆库，任务中心暂时为空"
          description="写入队列、文档导入与后台运行都挂在记忆库上：接入第一个智能体后会自动建库，任务记录随后出现。"
        />
      )}
      {errorMessage && <TableError message={errorMessage} onRetry={retryAll} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="在途写入"
          hint="排队与提取中的受理行"
          value={metrics.data?.retainQueue.inflight}
          loading={metrics.isPending}
        />
        <MetricCard
          label="滞留行"
          hint="超过 10 分钟未完成"
          value={metrics.data?.retainQueue.stale}
          loading={metrics.isPending}
        />
        <MetricCard
          label="最近 7 天 LLM 调用"
          hint="全部插件调用次数"
          value={metrics.data?.totals.calls}
          loading={metrics.isPending}
        />
        <MetricCard
          label="待裁决矛盾"
          hint="一致性巡检待人工裁决"
          value={overview.data?.governance.contradictionsPending}
          loading={overview.isPending}
        />
      </div>

      <div className="flex flex-col gap-4">
        <Section title="最近写入" hint="跨库最近的 retain 受理记录，点开进入该库的审计视图。">
          {overview.isPending ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-sm">
                <TableHead columns={['时间', '状态', '来源', '摘要']} />
                <tbody>
                  <TableSkeleton cols={4} />
                </tbody>
              </table>
            </div>
          ) : overview.isError ? (
            <EmptyRow text={getErrorMessage(overview.error, '最近写入加载失败')} />
          ) : audits.length === 0 ? (
            <EmptyRow text="还没有写入记录。" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-sm">
                <TableHead columns={['时间', '状态', '来源', '摘要']} />
                <tbody>
                  {audits.map((item: RetainAudit) => (
                    <tr
                      key={item.id}
                      className="border-b border-border/60 last:border-0 hover:bg-accent/40"
                    >
                      <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                        {formatDateTime(item.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <AuditStatusBadge status={item.status} />
                      </td>
                      <td className="py-2.5 pr-3 text-muted-foreground">{item.source}</td>
                      <td className="py-2.5 pr-3">
                        <Link
                          to={bankHref(item.bankId, 'audit')}
                          title={item.rawDigest}
                          className="break-words text-foreground/90 hover:text-primary"
                        >
                          {clip(item.rawDigest, DIGEST_LIMIT)}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="最近巩固运行" hint="跨库的巩固分诊运行，点开进入该库的巩固视图。">
          {overview.isPending ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-sm">
                <TableHead columns={['库名', '候选', '合并', '撤回', '时间']} />
                <tbody>
                  <TableSkeleton cols={5} />
                </tbody>
              </table>
            </div>
          ) : overview.isError ? (
            <EmptyRow text={getErrorMessage(overview.error, '最近巩固运行加载失败')} />
          ) : runs.length === 0 ? (
            <EmptyRow text="还没有巩固运行记录。" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-sm">
                <TableHead columns={['库名', '候选', '合并', '撤回', '时间']} />
                <tbody>
                  {runs.map((run: ConsolidationRun) => (
                    <tr
                      key={run.id}
                      className="border-b border-border/60 last:border-0 hover:bg-accent/40"
                    >
                      <td className="py-2.5 pr-3">
                        <Link
                          to={bankHref(run.bankId, 'consolidation')}
                          className="break-words text-foreground/90 hover:text-primary"
                        >
                          {bankNameById.get(run.bankId) ?? run.bankId.slice(0, 8)}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{run.candidates}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{run.merged}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{run.invalidated}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                        {formatDateTime(run.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="各库体量" hint="跨库的事实、经验、观察与实体计数，进入库内总览继续查看。">
          {overview.isPending ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <TableHead columns={['库名', '事实', '经验', '观察', '实体', '最近写入', '进入']} />
                <tbody>
                  <TableSkeleton cols={7} />
                </tbody>
              </table>
            </div>
          ) : overview.isError ? (
            <EmptyRow text={getErrorMessage(overview.error, '各库体量加载失败')} />
          ) : banks.length === 0 ? (
            <EmptyRow text="还没有可统计的记忆库。" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <TableHead columns={['库名', '事实', '经验', '观察', '实体', '最近写入', '进入']} />
                <tbody>
                  {banks.map((bank: BankUsage) => (
                    <tr
                      key={bank.bankId}
                      className="border-b border-border/60 last:border-0 hover:bg-accent/40"
                    >
                      <td className="py-2.5 pr-3">
                        <Link
                          to={bankHref(bank.bankId, 'home')}
                          className="break-words text-foreground/90 hover:text-primary"
                        >
                          {bank.bankName}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{bank.facts}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{bank.experiences}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{bank.observations}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{bank.entities}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                        {formatDateTime(bank.lastWriteAt)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-xs">
                        <Link
                          to={bankHref(bank.bankId, 'documents')}
                          className="text-muted-foreground hover:text-primary"
                        >
                          文档
                        </Link>
                        <span className="px-1.5 text-border" aria-hidden>
                          /
                        </span>
                        <Link
                          to={bankHref(bank.bankId, 'audit')}
                          className="text-muted-foreground hover:text-primary"
                        >
                          审计
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </PageShell>
  );
};

export default GlobalTasksPage;

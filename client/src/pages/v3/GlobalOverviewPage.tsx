import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Bot,
  Database,
  GitBranch,
  Sparkles,
  Table2,
} from 'lucide-react';
import type {
  AgentRecord,
  BankUsage,
  GlobalOverview,
  RetainAudit,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import NoBankState from '@client/src/components/memory/NoBankState';
import { bankHref } from '@client/src/components/memory/bank-views';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import TrendChart from '@client/src/components/memory/overview/TrendChart';
import { getGlobalOverview } from '@client/src/api/memory/overview';
import { listAgents } from '@client/src/api/memory/agents';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatCompact, formatDateTime } from '@client/src/utils/format';

const KpiCard = ({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof Bot;
}) => (
  <div className="bd-card flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>{label}</span>
      <Icon className="h-4 w-4" aria-hidden />
    </div>
    <div className="font-mono text-2xl font-semibold tabular-nums text-foreground sm:text-3xl">
      {value}
    </div>
    <div className="text-xs leading-relaxed text-muted-foreground">{hint}</div>
  </div>
);

const KpiSkeleton = () => (
  <div className="bd-card flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
    <Skeleton className="h-3.5 w-20" />
    <Skeleton className="h-8 w-24" />
    <Skeleton className="h-3 w-32" />
  </div>
);

const TableSkeleton = ({ rows = 5 }: { rows?: number }) => (
  <div className="flex flex-col gap-2 p-4">
    {Array.from({ length: rows }).map((_, index) => (
      <Skeleton key={index} className="h-12 w-full rounded-xl" />
    ))}
  </div>
);

/** v3 记忆控制台：紧凑 KPI + 智能体/记忆库表 + 右栏治理待办与系统口径 */
const GlobalOverviewPage = () => {
  const { t } = useTranslation('globalOverview');
  const overview = useQuery<GlobalOverview>({
    queryKey: ['v3-overview', 'global'],
    queryFn: () => getGlobalOverview(),
  });
  const agents = useQuery<AgentRecord[]>({
    queryKey: ['v3-overview', 'agents'],
    queryFn: listAgents,
  });

  const errorMessage: string | null = overview.isError
    ? getErrorMessage(overview.error, t('loadFailed'))
    : null;

  const totals = overview.data?.totals;
  const governance = overview.data?.governance;
  const agentList: AgentRecord[] = agents.data ?? [];
  const usageByBank = new Map<string, BankUsage>();
  (overview.data?.banks ?? []).forEach((row: BankUsage) => usageByBank.set(row.bankId, row));

  const memoryTotal: number = totals
    ? totals.worldFacts + totals.experiences + totals.observations
    : 0;
  const noBanks: boolean = totals !== undefined && totals.banks === 0;

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/access">
            {t('accessAction')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </Button>
      }
    >
      {errorMessage !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <span className="min-w-0 break-words">{errorMessage}</span>
          <Button variant="outline" size="sm" onClick={() => void overview.refetch()}>
            {t('common:retry')}
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-ai-section-type="card-stat">
        {overview.isPending || !totals ? (
          Array.from({ length: 4 }).map((_, index) => <KpiSkeleton key={index} />)
        ) : (
          <>
            <KpiCard
              label={t('kpi.banks.label')}
              value={String(totals.banks)}
              hint={t('kpi.banks.hint', { count: totals.agents })}
              icon={Bot}
            />
            <KpiCard
              label={t('kpi.memoryTotal.label')}
              value={formatCompact(memoryTotal)}
              hint={t('kpi.memoryTotal.hint', {
                facts: formatCompact(totals.worldFacts),
                experiences: formatCompact(totals.experiences),
                observations: formatCompact(totals.observations),
                models: formatCompact(totals.mentalModels),
              })}
              icon={Database}
            />
            <KpiCard
              label={t('kpi.entities.label')}
              value={formatCompact(totals.entities)}
              hint={t('kpi.entities.hint', {
                relations: formatCompact(totals.relations),
                documents: formatCompact(totals.documents),
              })}
              icon={GitBranch}
            />
            <KpiCard
              label={t('kpi.skillCards.label')}
              value={String(totals.skillCards)}
              hint={t('kpi.skillCards.hint', { count: totals.skillCandidatesPending })}
              icon={Sparkles}
            />
          </>
        )}
      </div>

      {overview.data?.daily && (
        <section className="bd-card mt-4 rounded-2xl border border-border bg-card p-4">
          <TrendChart
            stats={overview.data.daily}
            title={t('trend.title')}
            caption={t('trend.caption')}
          />
        </section>
      )}

      {noBanks ? (
        <NoBankState
          title={t('noBanks.title')}
          description={t('noBanks.description')}
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section className="bd-card min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  {t('agentsTable.title')}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t('agentsTable.description')}
                </p>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link to="/agents">
                  {t('agentsTable.allAgents')}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </Button>
            </header>

            {agents.isPending || overview.isPending ? (
              <TableSkeleton />
            ) : agentList.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                {t('agentsTable.empty')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] table-fixed border-collapse text-sm">
                  <colgroup>
                    <col />
                    <col style={{ width: 84 }} />
                    <col style={{ width: 200 }} />
                    <col style={{ width: 92 }} />
                    <col style={{ width: 76 }} />
                    <col style={{ width: 140 }} />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                      <th className="whitespace-nowrap px-3 py-2.5">{t('agentsTable.columns.agent')}</th>
                      <th className="w-20 whitespace-nowrap px-3 py-2.5">{t('agentsTable.columns.status')}</th>
                      <th className="w-52 whitespace-nowrap px-3 py-2.5">{t('agentsTable.columns.bank')}</th>
                      <th className="w-24 whitespace-nowrap px-3 py-2.5 text-right">{t('agentsTable.columns.memory')}</th>
                      <th className="w-20 whitespace-nowrap px-3 py-2.5 text-right">{t('agentsTable.columns.entities')}</th>
                      <th className="w-36 whitespace-nowrap px-3 py-2.5">{t('agentsTable.columns.lastActivity')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agentList.map((agent: AgentRecord) => {
                      const usage: BankUsage | undefined = usageByBank.get(agent.bankId);
                      const memoryCount: number = usage
                        ? usage.facts + usage.experiences + usage.observations + usage.mentalModels
                        : 0;
                      const statusLabel: string =
                        agent.status === 'active'
                          ? t('agentsTable.status.active')
                          : agent.status === 'pending'
                            ? t('agentsTable.status.pending')
                            : t('agentsTable.status.disabled');
                      return (
                        <tr
                          key={agent.id}
                          className="border-b border-border/60 last:border-0 hover:bg-muted/30"
                        >
                          <td className="px-3 py-3">
                            <Link
                              to={bankHref(agent.bankId, 'home')}
                              className="block truncate font-medium text-foreground hover:text-primary"
                            >
                              {agent.agentName}
                            </Link>
                            <span className="block truncate font-mono text-xs text-muted-foreground">
                              {agent.id}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <Badge
                              variant={
                                agent.status === 'active'
                                  ? 'default'
                                  : agent.status === 'pending'
                                    ? 'secondary'
                                    : 'outline'
                              }
                            >
                              {statusLabel}
                            </Badge>
                          </td>
                          <td className="px-3 py-3">
                            <Link
                              to={bankHref(agent.bankId, 'home')}
                              className="block truncate text-foreground hover:text-primary"
                            >
                              {usage?.bankName ?? t('agentsTable.unknownBank')}
                            </Link>
                            <span className="block truncate font-mono text-xs text-muted-foreground">
                              {agent.bankId}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-foreground">
                            {usage ? formatCompact(memoryCount) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-muted-foreground">
                            {usage ? formatCompact(usage.entities) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-muted-foreground">
                            {usage?.lastWriteAt
                              ? formatDateTime(usage.lastWriteAt)
                              : formatDateTime(agent.onboardedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <aside className="flex min-w-0 flex-col gap-4">
            <section className="bd-card rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  {t('governance.title')}
                </h2>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/governance">{t('governance.action')}</Link>
                </Button>
              </div>
              <ul className="mt-3 flex flex-col divide-y divide-border/60">
                {[
                  {
                    key: 'contradictionsPending',
                    labelKey: 'governance.items.contradictionsPending',
                    value: governance?.contradictionsPending ?? 0,
                  },
                  {
                    key: 'invalidatedActive',
                    labelKey: 'governance.items.invalidatedActive',
                    value: governance?.invalidatedActive ?? 0,
                  },
                  {
                    key: 'degradedWrites',
                    labelKey: 'governance.items.degradedWrites',
                    value: (governance?.degradedAudits ?? 0) + (governance?.failedAudits ?? 0),
                  },
                  {
                    key: 'skillCandidates',
                    labelKey: 'governance.items.skillCandidates',
                    value: totals?.skillCandidatesPending ?? 0,
                  },
                ].map((item: { key: string; labelKey: string; value: number }) => (
                  <li key={item.key} className="flex items-center justify-between gap-2 py-2">
                    <Link
                      to="/governance"
                      className="text-sm text-muted-foreground hover:text-foreground"
                    >
                      {t(item.labelKey)}
                    </Link>
                    <span className="font-mono text-sm tabular-nums text-foreground">
                      {item.value}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="bd-card rounded-2xl border border-border bg-card p-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Table2 className="h-4 w-4 text-muted-foreground" aria-hidden />
                {t('system.title')}
              </h2>
              <dl className="mt-3 flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{t('system.networks')}</dt>
                  <dd className="text-foreground">{t('system.networksValue')}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{t('system.mentalModels')}</dt>
                  <dd className="font-mono text-foreground">
                    {totals ? formatCompact(totals.mentalModels) : '—'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{t('system.documents')}</dt>
                  <dd className="font-mono text-foreground">
                    {totals ? formatCompact(totals.documents) : '—'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{t('system.recentWrite')}</dt>
                  <dd className="font-mono text-foreground">
                    {overview.data?.recentAudits?.[0]
                      ? formatDateTime(overview.data.recentAudits[0].createdAt)
                      : '—'}
                  </dd>
                </div>
              </dl>
              {/* 最近写入来源摘要：保留可见的审计线索，不额外发请求 */}
              <ul className="mt-3 flex flex-col gap-1 border-t border-border/60 pt-3">
                {(overview.data?.recentAudits ?? [])
                  .slice(0, 3)
                  .map((audit: RetainAudit) => (
                    <li
                      key={audit.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="min-w-0 truncate text-muted-foreground">
                        {audit.source}
                      </span>
                      <span className="shrink-0 font-mono text-muted-foreground">
                        {formatDateTime(audit.createdAt)}
                      </span>
                    </li>
                  ))}
              </ul>
            </section>

            <section className="bd-card rounded-2xl border border-border bg-card p-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Sparkles className="h-4 w-4 text-muted-foreground" aria-hidden />
                {t('whereToLook.title')}
              </h2>
              <ul className="mt-3 flex flex-col gap-1.5 text-sm">
                {[
                  { to: '/agents', labelKey: 'whereToLook.agents' },
                  { to: '/entities', labelKey: 'whereToLook.entities' },
                  { to: '/operations', labelKey: 'whereToLook.operations' },
                  { to: '/audit', labelKey: 'whereToLook.audit' },
                  { to: '/governance', labelKey: 'whereToLook.governance' },
                ].map((item: { to: string; labelKey: string }) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      className="flex items-center justify-between gap-2 text-muted-foreground hover:text-foreground"
                    >
                      {t(item.labelKey)}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      )}
    </PageShell>
  );
};

export default GlobalOverviewPage;

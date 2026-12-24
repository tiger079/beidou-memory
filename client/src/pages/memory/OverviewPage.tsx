import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Gauge } from 'lucide-react';
import type { BankUsage } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import StatCard from '@client/src/components/memory/StatCard';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Button } from '@client/src/components/ui/button';
import { useBanks } from '@client/src/components/memory/BankContext';
import { getGlobalOverview } from '@client/src/api/memory/overview';
import { formatDateTime } from '@client/src/utils/format';
import TrendChart from '@client/src/components/memory/overview/TrendChart';
import { RecentAudits, RecentRuns } from '@client/src/components/memory/overview/RecentActivity';

const GOVERNANCE_ITEMS = [
  {
    key: 'contradictionsPending',
    to: '/contradictions',
  },
  {
    key: 'invalidatedActive',
    to: '/consolidation',
  },
  {
    key: 'degradedAudits',
    to: '/audit',
  },
  {
    key: 'failedAudits',
    to: '/audit',
  },
] as const;

const OverviewPage = () => {
  const { t } = useTranslation('overview');
  const { selectBank } = useBanks();
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['memory', 'global-overview'],
    queryFn: () => getGlobalOverview(14),
    staleTime: 60_000,
  });

  const bankNameOf = (bankId: string): string =>
    data?.banks.find((bank: BankUsage) => bank.bankId === bankId)?.bankName ?? t('unknownBank');

  const openBankOverview = (bankId: string) => {
    selectBank(bankId);
    navigate('/bank-overview');
  };

  if (isLoading) {
    return (
      <PageShell title={t('title')} description={t('description')} icon={Gauge}>
        <div
          data-ai-section-type="card-stat"
          className="grid grid-cols-2 gap-4 md:grid-cols-4"
        >
          {Array.from({ length: 4 }).map((_, i: number) => (
            <Skeleton key={i} className="h-28 rounded-3xl" />
          ))}
        </div>
        <Skeleton className="h-[360px] rounded-3xl" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-64 rounded-3xl" />
        </div>
      </PageShell>
    );
  }

  if (isError || !data) {
    return (
      <PageShell title={t('title')} description={t('description')} icon={Gauge}>
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
          <Button variant="outline" onClick={() => void refetch()}>
            {t('common:retry')}
          </Button>
        </div>
      </PageShell>
    );
  }

  const memoryTotal =
    data.totals.worldFacts +
    data.totals.experiences +
    data.totals.observations +
    data.totals.mentalModels;
  const governanceTotal =
    data.governance.contradictionsPending +
    data.governance.invalidatedActive +
    data.governance.degradedAudits +
    data.governance.failedAudits;

  return (
    <PageShell title={t('title')} description={t('description')} icon={Gauge}>
      <div data-ai-section-type="card-stat" className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard
          label={t('banks')}
          value={data.totals.banks}
          hint={t('agentsHint', { count: data.totals.agents })}
        />
        <StatCard
          label={t('memoryTotal')}
          value={memoryTotal}
          hint={t('memoryHint', {
            facts: data.totals.worldFacts,
            experiences: data.totals.experiences,
            observations: data.totals.observations,
            models: data.totals.mentalModels,
          })}
        />
        <StatCard
          label={t('entities')}
          value={data.totals.entities}
          hint={t('relationsHint', { count: data.totals.relations })}
        />
        <StatCard
          label={t('skillCards')}
          value={data.totals.skillCards}
          hint={
            data.totals.skillCandidatesPending > 0
              ? t('candidatesPending', { count: data.totals.skillCandidatesPending })
              : t('noCandidates')
          }
        />
      </div>

      <Card className="bd-reveal rounded-3xl">
        <CardContent className="p-6">
          <TrendChart stats={data.daily} title={t('trendTitle')} caption={t('trendCaption')} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium">{t('governance')}</h2>
              <span className="font-mono text-[11px] text-muted-foreground">
                {t('governanceTotal', { count: governanceTotal })}
              </span>
            </div>
            <ul className="flex flex-col gap-2">
              {GOVERNANCE_ITEMS.map((item) => {
                const count = data.governance[item.key];
                const label = t(`govItems.${item.key}.label`);
                return (
                  <li key={item.key}>
                    <Link
                      to={item.to}
                      className="flex items-center justify-between gap-4 rounded-2xl border px-4 py-3 transition-colors hover:bg-accent"
                      aria-label={t('govAria', { label, count })}
                    >
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm">{label}</span>
                        <span className="text-xs text-muted-foreground">
                          {t(`govItems.${item.key}.hint`)}
                        </span>
                      </span>
                      <span
                        className={`font-mono text-xl ${count > 0 ? 'text-primary' : 'text-muted-foreground'}`}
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

        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium">{t('bankVolumes')}</h2>
              <span className="font-mono text-[11px] text-muted-foreground">
                {t('bankVolumesHint')}
              </span>
            </div>
            <ul className="flex flex-col gap-2">
              {data.banks.map((bank: BankUsage) => (
                <li key={bank.bankId}>
                  <button
                    type="button"
                    onClick={() => openBankOverview(bank.bankId)}
                    className="flex w-full flex-wrap items-center justify-between gap-4 rounded-2xl border px-4 py-3 text-left transition-colors hover:bg-accent"
                    aria-label={t('openBankAria', { name: bank.bankName })}
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {bank.bankName}
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      </span>
                      <span className="flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
                        <span className="whitespace-nowrap">{t('facts', { count: bank.facts })}</span>
                        <span className="whitespace-nowrap">{t('experiences', { count: bank.experiences })}</span>
                        <span className="whitespace-nowrap">{t('observations', { count: bank.observations })}</span>
                        <span className="whitespace-nowrap">{t('mentalModels', { count: bank.mentalModels })}</span>
                      </span>
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {t('lastWrite', { time: bank.lastWriteAt ? formatDateTime(bank.lastWriteAt) : '—' })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="bd-reveal rounded-3xl">
          <CardContent className="p-6">
            <RecentAudits audits={data.recentAudits} bankNameOf={bankNameOf} />
          </CardContent>
        </Card>
        <Card className="bd-reveal rounded-3xl">
          <CardContent className="p-6">
            <RecentRuns runs={data.recentRuns} bankNameOf={bankNameOf} />
          </CardContent>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        {t('footnote')}
      </p>
    </PageShell>
  );
};

export default OverviewPage;

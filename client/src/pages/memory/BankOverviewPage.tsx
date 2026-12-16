import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Compass, Fingerprint } from 'lucide-react';
import PageShell from '@client/src/components/memory/PageShell';
import StatCard from '@client/src/components/memory/StatCard';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Button } from '@client/src/components/ui/button';
import { useBanks } from '@client/src/components/memory/BankContext';
import { getBankOverview } from '@client/src/api/memory/overview';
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

const BankOverviewPage = () => {
  const { t } = useTranslation('bankOverview');
  const { banks, selectedBank, loading } = useBanks();
  const bankId = selectedBank?.id ?? '';

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['memory', 'bank-overview', bankId],
    queryFn: () => getBankOverview(bankId, 14),
    enabled: bankId.length > 0,
    staleTime: 60_000,
  });

  const shellDescription = selectedBank
    ? t('descriptionWithBank', { name: selectedBank.name })
    : t('descriptionFallback');

  const body = (() => {
    if (loading && banks.length === 0) {
      return (
        <div data-ai-section-type="card-stat" className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i: number) => (
            <Skeleton key={i} className="h-28 rounded-3xl" />
          ))}
        </div>
      );
    }
    if (banks.length === 0) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">{t('noBanks')}</p>
          <Button asChild variant="outline">
            <Link to="/profile" className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4" aria-hidden />
              {t('openProfile')}
            </Link>
          </Button>
        </div>
      );
    }
    if (!selectedBank) {
      return (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t('selectBank')}
        </div>
      );
    }
    if (isLoading) {
      return (
        <>
          <div data-ai-section-type="card-stat" className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i: number) => (
              <Skeleton key={i} className="h-28 rounded-3xl" />
            ))}
          </div>
          <Skeleton className="h-[360px] rounded-3xl" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-64 rounded-3xl" />
            <Skeleton className="h-64 rounded-3xl" />
          </div>
        </>
      );
    }
    if (isError || !data) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
          <Button variant="outline" onClick={() => void refetch()}>
            {t('common:retry')}
          </Button>
        </div>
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
      <>
        <div data-ai-section-type="card-stat" className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatCard
            label={t('memoryTotal')}
            value={memoryTotal}
            accent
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
          <StatCard
            label={t('documents')}
            value={data.totals.documents}
            hint={t('agentsHint', { count: data.totals.agents })}
          />
        </div>

        <Card className="bd-reveal rounded-3xl">
          <CardContent className="p-6">
            <TrendChart stats={data.daily} title={t('trendTitle')} caption={selectedBank.name} />
          </CardContent>
        </Card>

        <Card className="bd-reveal rounded-3xl">
          <CardContent className="flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium">{t('governance')}</h2>
              <span className="font-mono text-[11px] text-muted-foreground">
                {t('governanceTotal', { count: governanceTotal })}
              </span>
            </div>
            <ul className="grid gap-2 md:grid-cols-2">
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

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="bd-reveal rounded-3xl">
            <CardContent className="p-6">
              <RecentAudits audits={data.recentAudits} />
            </CardContent>
          </Card>
          <Card className="bd-reveal rounded-3xl">
            <CardContent className="p-6">
              <RecentRuns runs={data.recentRuns} />
            </CardContent>
          </Card>
        </div>
      </>
    );
  })();

  return (
    <PageShell title={t('title')} description={shellDescription} icon={Compass}>
      {body}
    </PageShell>
  );
};

export default BankOverviewPage;

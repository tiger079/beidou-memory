import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Link2, RefreshCw } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { LinkStatsResponse, RelationTypeCount } from '@shared/api.interface';
import { LINK_FAMILIES } from '@shared/relation-taxonomy';
import type { LinkFamily } from '@shared/relation-taxonomy';
import { useBanks } from '@client/src/components/memory/BankContext';
import StatCard from '@client/src/components/memory/StatCard';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { getLinkStats } from '@client/src/api/memory/console';
import { logger } from '@client/src/platform/logger';
import { getErrorMessage } from '@client/src/utils/api-error';

/** 谓语细分默认折叠展示的条数 */
const TYPES_COLLAPSED_COUNT = 6;

function formatDensity(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

const LinkStatsSkeleton = () => (
  <>
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {[0, 1, 2, 3].map((i: number) => (
        <Card key={i} className="rounded-3xl">
          <CardContent className="flex flex-col gap-2 p-6">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-9 w-16" />
          </CardContent>
        </Card>
      ))}
    </div>
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-3 p-6">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-6 w-3/5" />
      </CardContent>
    </Card>
  </>
);

const LinkStatsPanel = () => {
  const { t } = useTranslation('ops');
  const { selectedBank, selectedBankId } = useBanks();
  const [typesExpanded, setTypesExpanded] = useState(false);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<LinkStatsResponse>({
    queryKey: ['memory', 'link-stats', selectedBankId],
    enabled: Boolean(selectedBankId),
    queryFn: async (): Promise<LinkStatsResponse> => {
      try {
        return await getLinkStats(selectedBankId);
      } catch (err) {
        logger.error('加载链接层统计失败', err);
        throw err;
      }
    },
  });

  const familyCounts = useMemo<Record<LinkFamily, number>>(() => {
    const counts: Record<LinkFamily, number> = {
      temporal: 0,
      semantic: 0,
      entity: 0,
      causal: 0,
    };
    for (const row of data?.byFamily ?? []) {
      counts[row.family] = (counts[row.family] ?? 0) + row.count;
    }
    return counts;
  }, [data]);

  const entityFamilyCounts = useMemo<Record<LinkFamily, number>>(() => {
    const counts: Record<LinkFamily, number> = {
      temporal: 0,
      semantic: 0,
      entity: 0,
      causal: 0,
    };
    for (const row of data?.entityByFamily ?? []) {
      counts[row.family] = (counts[row.family] ?? 0) + row.count;
    }
    return counts;
  }, [data]);

  const typeRows = useMemo<RelationTypeCount[]>(() => {
    const rows: RelationTypeCount[] = (data?.types ?? []).filter(
      (row: RelationTypeCount) => row.count > 0,
    );
    return [...rows].sort((a: RelationTypeCount, b: RelationTypeCount) => b.count - a.count);
  }, [data]);

  const visibleTypes: RelationTypeCount[] = typesExpanded
    ? typeRows
    : typeRows.slice(0, TYPES_COLLAPSED_COUNT);
  const hasMoreTypes = typeRows.length > TYPES_COLLAPSED_COUNT;

  const retryButton = (
    <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
      <RefreshCw aria-hidden />
      {t('common:retry')}
    </Button>
  );

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link2 className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <h2 className="text-base font-medium">{t('linkStats.title')}</h2>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {selectedBank?.name ?? t('linkStats.noBank')}
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={!selectedBankId || isLoading || isFetching}
        >
          <RefreshCw aria-hidden />
          {t('common:refresh')}
        </Button>
      </div>

      {!selectedBankId ? (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t('linkStats.selectBankFirst')}
        </div>
      ) : isError && !data ? (
        <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">
            {getErrorMessage(error, t('linkStats.loadFailed'))}
          </p>
          {retryButton}
        </div>
      ) : !data ? (
        <LinkStatsSkeleton />
      ) : (
        <>
          <div
            data-ai-section-type="card-stat"
            className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6"
          >
            <StatCard
              label={t('linkStats.entityLinks')}
              value={data.entityLinkTotal}
              hint={t('linkStats.entityLinksHint')}
            />
            <StatCard
              label={t('linkStats.unitLinks')}
              value={data.unitLinkTotal}
              accent
              hint={t('linkStats.unitLinksHint')}
            />
            <StatCard
              label={t('linkStats.memories')}
              value={data.memoryTotal}
              hint={t('linkStats.memoriesHint')}
            />
            <StatCard
              label={t('linkStats.coverage')}
              value={`${data.coverage.toFixed(1)}%`}
              accent
              hint={t('linkStats.coverageHint', {
                linked: data.linkedMemories,
                total: data.memoryTotal,
              })}
            />
            <StatCard
              label={t('linkStats.unitDensity')}
              value={formatDensity(data.densityUnitLinks)}
              hint={t('linkStats.unitDensityHint')}
            />
            <StatCard
              label={t('linkStats.allDensity')}
              value={formatDensity(data.densityAllLinks)}
              hint={t('linkStats.allDensityHint')}
            />
          </div>

          {data.coverageWarning && (
            <div
              role="alert"
              className="flex flex-col gap-1 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3"
            >
              <p className="text-sm font-medium text-warning-foreground">
                {t('linkStats.coverageWarning', {
                  coverage: data.coverageWarning.coverage.toFixed(1),
                  linked: data.coverageWarning.linkedMemories,
                  total: data.coverageWarning.memoryTotal,
                })}
              </p>
              <p className="text-xs text-muted-foreground">
                {data.coverageWarning.action}
              </p>
            </div>
          )}

          {data.unitLinkTotal === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed p-10 text-center">
              <p className="text-sm text-muted-foreground">{t('linkStats.noLinks')}</p>
              <p className="font-mono text-xs text-muted-foreground">
                {t('linkStats.noLinksMono', { total: data.memoryTotal })}
              </p>
            </div>
          ) : (
            <Card className="rounded-3xl">
              <CardContent className="flex flex-col gap-4 p-6">
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('linkStats.familyUnit')}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {LINK_FAMILIES.map((family: LinkFamily) => (
                      <Badge key={family} variant="secondary" className="gap-2 font-mono text-xs">
                        {t(`family.${family}`)}
                        <span className="text-primary">{familyCounts[family]}</span>
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('linkStats.familyEntity')}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {LINK_FAMILIES.map((family: LinkFamily) => (
                      <Badge key={family} variant="outline" className="gap-2 font-mono text-xs">
                        {t(`family.${family}`)}
                        <span className="text-muted-foreground">{entityFamilyCounts[family]}</span>
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="h-px w-full bg-border" aria-hidden />

                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('linkStats.types')}
                  </span>
                  {typeRows.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t('linkStats.typesEmpty')}</p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                        {visibleTypes.map((row: RelationTypeCount) => (
                          <div
                            key={row.type}
                            className="flex items-center justify-between gap-3 rounded-xl border bg-background/40 px-3 py-2"
                          >
                            <span className="truncate text-sm">
                              {t(`relationType.${row.type}`, { defaultValue: row.type })}
                            </span>
                            <span className="shrink-0 font-mono text-sm text-primary">
                              {row.count}
                            </span>
                          </div>
                        ))}
                      </div>
                      {hasMoreTypes && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="self-start"
                          onClick={() => setTypesExpanded((prev: boolean) => !prev)}
                          aria-expanded={typesExpanded}
                        >
                          {typesExpanded ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
                          {typesExpanded
                            ? t('linkStats.collapse')
                            : t('linkStats.expandAll', { count: typeRows.length })}
                        </Button>
                      )}
                    </>
                  )}
                  {data.unclassifiedRelations > 0 && (
                    <p className="font-mono text-xs text-muted-foreground">
                      {t('linkStats.unclassified', { count: data.unclassifiedRelations })}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </section>
  );
};

export default LinkStatsPanel;

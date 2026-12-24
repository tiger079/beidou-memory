import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, GitMerge, Search, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  EntityListItem,
  LinkFamilyCount,
  LinkStatsResponse,
  MemoryGraphMemoryNode,
  PageResult,
  RelationEdge,
} from '@shared/api.interface';
import { Table, TableColumnsType } from '@client/src/platform/table';
import PageShell from '@client/src/components/memory/PageShell';
import NoBankState from '@client/src/components/memory/NoBankState';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import ConstellationGraph from '@client/src/components/memory/ConstellationGraph';
import { SpeakerBadge } from '@client/src/components/memory/SpeakerBadge';
import type { ConstellationNode } from '@client/src/components/memory/use-constellation-data';
import { useMemoryGraph } from '@client/src/components/memory/use-constellation-data';
import { bankHref } from '@client/src/components/memory/bank-views';
import {
  CONSTELLATION_ENTITY_COLOR,
  CONSTELLATION_FAMILY_COLORS,
  CONSTELLATION_MEMORY_COLORS,
  CONSTELLATION_SKILL_COLOR,
} from '@client/src/components/memory/constellation-style';
import { getLinkStats, listEntities } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatCompact } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Skeleton } from '@client/src/components/ui/skeleton';

const PAGE_SIZE = 10;

interface SelectedNode {
  id: string;
  name: string;
  kind: 'entity' | 'skill' | 'memory';
  network?: string;
  content?: string;
  refCount?: number;
  degree?: number;
}

const NETWORK_LABELS: Record<string, string> = {
  world_fact: 'common:network.worldFact',
  experience: 'common:network.experience',
  observation: 'common:network.observation',
  mental_model: 'common:network.mentalModel',
};

const NETWORK_COLORS: Record<string, string> = {
  world_fact: CONSTELLATION_MEMORY_COLORS.world_fact,
  experience: CONSTELLATION_MEMORY_COLORS.experience,
  observation: CONSTELLATION_MEMORY_COLORS.observation,
  mental_model: CONSTELLATION_MEMORY_COLORS.mental_model,
};

interface RelationRow {
  id: string;
  relation: string;
  otherName: string;
}

/** v3 实体页：星座画布优先 + 右侧选中面板 + 下方实体表（表为次级） */
const GlobalEntitiesPage = () => {
  const { t } = useTranslation('globalEntities');
  const { selectedBankId } = useBanks();
  const { page, q, setPage, setFilter } = useBankViewState();
  const [keyword, setKeyword] = useState(q);
  const [selected, setSelected] = useState<SelectedNode | null>(null);

  const networkLabel = (network: string | undefined): string => {
    const key: string | undefined = network === undefined ? undefined : NETWORK_LABELS[network];
    return key === undefined ? (network ?? '') : t(key);
  };

  const graphQuery = useMemoryGraph(selectedBankId, true);

  const linkStatsQuery = useQuery<LinkStatsResponse>({
    queryKey: ['v3-entities', 'link-stats', selectedBankId],
    enabled: Boolean(selectedBankId),
    queryFn: async (): Promise<LinkStatsResponse> => {
      try {
        return await getLinkStats(selectedBankId);
      } catch (error) {
        logger.error('加载链接层统计失败', error);
        throw error;
      }
    },
    staleTime: 5 * 60 * 1_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const entitiesQuery = useQuery<PageResult<EntityListItem>>({
    queryKey: ['v3-entities', 'list', selectedBankId, page, q],
    enabled: Boolean(selectedBankId),
    queryFn: async (): Promise<PageResult<EntityListItem>> => {
      try {
        return await listEntities({
          bankId: selectedBankId,
          page,
          pageSize: PAGE_SIZE,
          keyword: q.length > 0 ? q : undefined,
        });
      } catch (error) {
        logger.error('加载实体列表失败', error);
        throw error;
      }
    },
    staleTime: 5 * 60 * 1_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    (graphQuery.data?.entities ?? []).forEach((entity: EntityListItem) =>
      map.set(entity.id, entity.name),
    );
    (entitiesQuery.data?.items ?? []).forEach((entity: EntityListItem) =>
      map.set(entity.id, entity.name),
    );
    (graphQuery.data?.memories ?? []).forEach((memory: MemoryGraphMemoryNode) => {
      map.set(`${memory.network}:${memory.id}`, memory.content.slice(0, 24));
    });
    return map;
  }, [graphQuery.data, entitiesQuery.data]);

  const selectedMemory: MemoryGraphMemoryNode | undefined = useMemo(() => {
    if (selected === null || selected.kind !== 'memory') return undefined;
    return (graphQuery.data?.memories ?? []).find(
      (item: MemoryGraphMemoryNode) => `${item.network}:${item.id}` === selected.id,
    );
  }, [graphQuery.data, selected]);

  const relationGroups = useMemo(() => {
    const groups = new Map<string, RelationRow[]>();
    if (!selected) return groups;
    if (selected.kind === 'memory') {
      const memory: MemoryGraphMemoryNode | undefined = (graphQuery.data?.memories ?? []).find(
        (item: MemoryGraphMemoryNode) => `${item.network}:${item.id}` === selected.id,
      );
      const rows: RelationRow[] = (memory?.entities ?? []).map(
        (name: string, index: number) => ({
          id: `${selected.id}-mention-${index}`,
          relation: t('relation.mention'),
          otherName: name,
        }),
      );
      if (rows.length > 0) groups.set(t('relation.mentionEntities'), rows);
      return groups;
    }
    // relations 的 src/dst 是实体名，不是实体 id；用名字匹配才能命中一跳关系
    const selectedName: string = nameById.get(selected.id) ?? selected.name;
    (graphQuery.data?.relations ?? []).forEach((edge: RelationEdge) => {
      if (edge.src !== selectedName && edge.dst !== selectedName) return;
      const otherName: string = edge.src === selectedName ? edge.dst : edge.src;
      const key: string = edge.relationType ?? edge.relation ?? t('relation.default');
      const rows: RelationRow[] = groups.get(key) ?? [];
      rows.push({
        id: edge.id,
        relation: edge.relation,
        otherName,
      });
      groups.set(key, rows);
    });
    return groups;
  }, [graphQuery.data, nameById, selected, t]);

  const relationTotal: number = Array.from(relationGroups.values()).reduce(
    (sum: number, rows: RelationRow[]) => sum + rows.length,
    0,
  );

  const nodeCounts = useMemo(() => {
    const entities: EntityListItem[] = graphQuery.data?.entities ?? [];
    const skills: number = entities.filter((entity: EntityListItem) => entity.isSkillCard).length;
    const memories: MemoryGraphMemoryNode[] = graphQuery.data?.memories ?? [];
    const networks: Record<string, number> = {
      world_fact: 0,
      experience: 0,
      observation: 0,
      mental_model: 0,
    };
    memories.forEach((memory: MemoryGraphMemoryNode) => {
      if (networks[memory.network] !== undefined) networks[memory.network] += 1;
    });
    return {
      entity: entities.length - skills,
      skill: skills,
      worldFact: networks.world_fact,
      experience: networks.experience,
      observation: networks.observation,
      mentalModel: networks.mental_model,
    };
  }, [graphQuery.data]);

  const familyCounts = useMemo(() => {
    const counts: Record<string, number> = {
      temporal: 0,
      semantic: 0,
      entity: 0,
      causal: 0,
    };
    (linkStatsQuery.data?.byFamily ?? []).forEach((row: LinkFamilyCount) => {
      if (counts[row.family] !== undefined) counts[row.family] = row.count;
    });
    return counts;
  }, [linkStatsQuery.data]);

  const unitLinkTotal: number = linkStatsQuery.data?.unitLinkTotal ?? 0;
  const entityLinkTotal: number =
    linkStatsQuery.data?.entityLinkTotal ?? graphQuery.data?.relations.length ?? 0;

  const columns: TableColumnsType<EntityListItem> = [
    {
      title: t('table.columnName'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string, record: EntityListItem) => (
        <button
          type="button"
          className="text-left font-medium text-foreground hover:text-primary"
          onClick={() => setSelected({ id: record.id, name, kind: 'entity', refCount: record.refCount })}
        >
          {name}
        </button>
      ),
    },
    {
      title: t('table.columnAliases'),
      dataIndex: 'aliases',
      key: 'aliases',
      render: (aliases: string[]) => (
        <div className="flex flex-wrap items-center gap-1">
          {aliases.slice(0, 3).map((alias: string) => (
            <Badge key={alias} variant="secondary" className="font-mono text-xs">
              {alias}
            </Badge>
          ))}
          {aliases.length > 3 && (
            <span className="font-mono text-xs text-muted-foreground">
              +{aliases.length - 3}
            </span>
          )}
          {aliases.length === 0 && <span className="text-muted-foreground">—</span>}
        </div>
      ),
    },
    {
      title: t('table.columnRefCount'),
      dataIndex: 'refCount',
      key: 'refCount',
      width: 100,
      align: 'right',
      render: (refCount: number) => (
        <span className="font-mono tabular-nums text-foreground">{refCount}</span>
      ),
    },
    {
      title: t('table.columnAction'),
      key: 'action',
      width: 110,
      render: (_value: unknown, record: EntityListItem) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            setSelected({
              id: record.id,
              name: record.name,
              kind: 'entity',
              refCount: record.refCount,
            })
          }
        >
          {t('actions.viewInGraph')}
        </Button>
      ),
    },
  ];

  if (!selectedBankId) {
    return (
      <PageShell
        title={t('page.title')}
        description={t('page.noBankPageDescription')}
        icon={Share2}
      >
        <NoBankState
          title={t('page.noBankTitle')}
          description={t('page.noBankDescription')}
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      title={t('page.title')}
      description={t('page.description')}
      icon={Share2}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to={bankHref(selectedBankId, 'entity-merge')}>
            <GitMerge className="h-4 w-4" aria-hidden />
            {t('actions.mergeEntities')}
          </Link>
        </Button>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="bd-card min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">{t('graph.heading')}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t('graph.description')}
              </p>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              {t('graph.nodeCounts', {
                entities: formatCompact(nodeCounts.entity),
                skills: formatCompact(nodeCounts.skill),
                memories: formatCompact(graphQuery.data?.memories.length ?? 0),
                relations: formatCompact(graphQuery.data?.relations.length ?? 0),
              })}
            </span>
          </header>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
            <span className="text-muted-foreground">{t('graph.nodesLabel')}</span>
            {[
              ['graph.legendEntity', nodeCounts.entity, CONSTELLATION_ENTITY_COLOR],
              ['graph.legendSkill', nodeCounts.skill, CONSTELLATION_SKILL_COLOR],
              [
                'common:network.worldFact',
                nodeCounts.worldFact,
                CONSTELLATION_MEMORY_COLORS.world_fact,
              ],
              [
                'common:network.experience',
                nodeCounts.experience,
                CONSTELLATION_MEMORY_COLORS.experience,
              ],
              [
                'common:network.observation',
                nodeCounts.observation,
                CONSTELLATION_MEMORY_COLORS.observation,
              ],
              [
                'common:network.mentalModel',
                nodeCounts.mentalModel,
                CONSTELLATION_MEMORY_COLORS.mental_model,
              ],
            ].map(([labelKey, count, color]: [string, number, string]) => (
              <span key={labelKey} className="flex items-center gap-1.5">
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: color }}
                  aria-hidden
                />
                {t(labelKey)} <span className="font-mono">{count}</span>
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
            <span className="text-muted-foreground">{t('graph.memoryLinks')}</span>
            {[
              ['temporal', 'graph.family.temporal'],
              ['semantic', 'graph.family.semantic'],
              ['entity', 'graph.family.entity'],
              ['causal', 'graph.family.causal'],
            ].map(([key, labelKey]: [string, string]) => (
              <span key={key} className="flex items-center gap-1.5">
                <span
                  className="inline-block h-0.5 w-4 rounded-full"
                  style={{ backgroundColor: CONSTELLATION_FAMILY_COLORS[key] }}
                  aria-hidden
                />
                {t(labelKey)}{' '}
                {familyCounts[key] > 0 ? (
                  <span className="font-mono">{familyCounts[key]}</span>
                ) : (
                  <span className="text-muted-foreground/80">{t('graph.notBuilt')}</span>
                )}
              </span>
            ))}
            <span className="font-mono">
              {t('graph.entityRelations', { count: entityLinkTotal })}
            </span>
            <span className="text-muted-foreground/80">
              {t('graph.linkFamilyNote')}
            </span>
            {unitLinkTotal === 0 && (
              <span className="flex flex-wrap items-center gap-1.5">
                {t('graph.linkLayerMissing')}
                <Button asChild variant="ghost" size="sm" className="h-auto px-0 text-xs underline">
                  <Link to="/ops">{t('actions.goLinkBuild')}</Link>
                </Button>
              </span>
            )}
          </div>
          <div className="p-3">
            <ConstellationGraph
              bankId={selectedBankId}
              variant="entities"
              withMemories
              onNodeSelect={(node: ConstellationNode) =>
                setSelected({
                  id: node.id,
                  name: node.label || node.name,
                  kind: node.kind,
                  network: node.network,
                  content: node.content,
                  refCount: node.refCount,
                  degree: node.degree,
                })
              }
            />
          </div>
        </section>

        <aside className="bd-card flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{t('detail.heading')}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t('detail.hint')}
            </p>
          </div>

          {!selected ? (
            <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border bg-background/40 p-6 text-sm text-muted-foreground">
              <span>{t('detail.emptySelected')}</span>
              <span>{t('detail.emptyHint')}</span>
            </div>
          ) : (
            <>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        selected.kind === 'memory'
                          ? (NETWORK_COLORS[selected.network ?? ''] ?? CONSTELLATION_ENTITY_COLOR)
                          : selected.kind === 'skill'
                            ? CONSTELLATION_SKILL_COLOR
                            : CONSTELLATION_ENTITY_COLOR,
                    }}
                    aria-hidden
                  />
                  <span className="text-xs text-muted-foreground">
                    {selected.kind === 'memory'
                      ? t('detail.memoryKind', { network: networkLabel(selected.network) })
                      : selected.kind === 'skill'
                        ? t('detail.skillKind')
                        : t('detail.entityKind')}
                  </span>
                  {selected.kind === 'memory' && (
                    <SpeakerBadge speaker={selectedMemory?.speaker} />
                  )}
                </div>
                <div className="mt-1 line-clamp-2 text-base font-medium text-foreground">
                  {selected.name}
                </div>
                <div className="mt-1 truncate font-mono text-xs text-muted-foreground">
                  {selected.id}
                </div>
              </div>

              {selected.kind === 'memory' && selected.content !== undefined && (
                <div className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                  <div className="text-xs text-muted-foreground">{t('detail.contentSummary')}</div>
                  <p className="mt-1 line-clamp-6 text-sm leading-relaxed text-foreground">
                    {selected.content}
                  </p>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-border/70 bg-background/40 p-2">
                  <dt className="text-muted-foreground">
                    {selected.kind === 'memory' ? t('detail.refEntities') : t('detail.refCount')}
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm text-foreground">
                    {selected.kind === 'memory' ? relationTotal : (selected.refCount ?? '—')}
                  </dd>
                </div>
                <div className="rounded-lg border border-border/70 bg-background/40 p-2">
                  <dt className="text-muted-foreground">
                    {selected.kind === 'memory'
                      ? t('detail.inGraphDegree')
                      : t('detail.oneHopRelations')}
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm text-foreground">
                    {selected.kind === 'memory'
                      ? (selected.degree ?? relationTotal)
                      : relationTotal}
                  </dd>
                </div>
              </dl>

              <div className="rounded-lg border border-border/70 bg-background/40 p-2.5 text-xs">
                <span className="text-muted-foreground">{t('detail.sourceLabel')}</span>
                <span className="text-foreground">
                  {selected.kind === 'memory'
                    ? t('detail.memoryNetworkSource', {
                        network: networkLabel(selected.network),
                      })
                    : selected.kind === 'skill'
                      ? t('detail.skillCardSource')
                      : t('detail.entityRelationSource')}
                </span>
              </div>

              <div className="min-h-0 flex-1">
                <h3 className="text-xs font-medium text-muted-foreground">
                  {selected.kind === 'memory'
                    ? t('detail.memoryNeighbors')
                    : t('detail.relationNeighbors')}
                </h3>
                {relationGroups.size === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    {selected.kind === 'memory'
                      ? t('detail.emptyMemoryNeighbors')
                      : t('detail.emptyRelationNeighbors')}
                  </p>
                ) : (
                  <ul className="mt-2 flex max-h-[320px] flex-col gap-2 overflow-y-auto pr-1">
                    {Array.from(relationGroups.entries()).map(
                      ([relationType, rows]: [string, RelationRow[]]) => (
                        <li key={relationType} className="flex flex-col gap-1">
                          <span className="text-xs font-medium text-foreground">
                            {relationType} · {rows.length}
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {rows.slice(0, 6).map((row: RelationRow) => (
                              <Badge key={row.id} variant="outline" className="max-w-full truncate">
                                {row.otherName}
                              </Badge>
                            ))}
                            {rows.length > 6 && (
                              <span className="text-xs text-muted-foreground">
                                +{rows.length - 6}
                              </span>
                            )}
                          </div>
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </div>

              <Button asChild variant="outline" size="sm" className="mt-auto">
                <Link
                  to={
                    selected.kind === 'memory'
                      ? bankHref(selectedBankId, 'memories')
                      : bankHref(selectedBankId, 'entities')
                  }
                >
                  {selected.kind === 'memory'
                    ? t('detail.openMemoryInBank')
                    : t('detail.openEntityInBank')}
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </Button>
            </>
          )}
        </aside>
      </div>

      <section className="bd-card min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{t('table.heading')}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t('table.description')}
            </p>
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setFilter({ q: keyword.trim(), page: 1 });
            }}
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder={t('search.placeholder')}
                aria-label={t('search.ariaLabel')}
                className="w-56 pl-9"
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              {t('actions.search')}
            </Button>
          </form>
        </header>

        {entitiesQuery.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-11 w-full rounded-xl" />
            ))}
          </div>
        ) : entitiesQuery.isError ? (
          <div className="flex flex-wrap items-center gap-2 p-4 text-sm text-destructive">
            <span className="min-w-0 flex-1 break-words">
              {getErrorMessage(entitiesQuery.error, t('table.loadFailed'))}
            </span>
            <Button variant="outline" size="sm" onClick={() => void entitiesQuery.refetch()}>
              {t('actions.retry')}
            </Button>
          </div>
        ) : (
          <Table<EntityListItem>
            rowKey="id"
            columns={columns}
            dataSource={entitiesQuery.data?.items ?? []}
            pagination={{
              current: page,
              pageSize: PAGE_SIZE,
              total: entitiesQuery.data?.total ?? 0,
              showSizeChanger: false,
              onChange: (nextPage: number) => setPage(nextPage),
            }}
            locale={{ emptyText: t('table.empty') }}
          />
        )}
      </section>
    </PageShell>
  );
};

export default GlobalEntitiesPage;

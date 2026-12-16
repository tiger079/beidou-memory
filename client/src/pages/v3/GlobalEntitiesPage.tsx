import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, GitMerge, Search, Share2 } from 'lucide-react';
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
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Skeleton } from '@client/src/components/ui/skeleton';

const PAGE_SIZE = 10;

const compact = (value: number): string =>
  new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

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
  world_fact: '世界事实',
  experience: '经验',
  observation: '观察',
  mental_model: '心智模型',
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
  const { selectedBankId } = useBanks();
  const { page, q, setPage, setFilter } = useBankViewState();
  const [keyword, setKeyword] = useState(q);
  const [selected, setSelected] = useState<SelectedNode | null>(null);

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
          relation: '提及',
          otherName: name,
        }),
      );
      if (rows.length > 0) groups.set('提及实体', rows);
      return groups;
    }
    // relations 的 src/dst 是实体名，不是实体 id；用名字匹配才能命中一跳关系
    const selectedName: string = nameById.get(selected.id) ?? selected.name;
    (graphQuery.data?.relations ?? []).forEach((edge: RelationEdge) => {
      if (edge.src !== selectedName && edge.dst !== selectedName) return;
      const otherName: string = edge.src === selectedName ? edge.dst : edge.src;
      const key: string = edge.relationType ?? edge.relation ?? '关联';
      const rows: RelationRow[] = groups.get(key) ?? [];
      rows.push({
        id: edge.id,
        relation: edge.relation,
        otherName,
      });
      groups.set(key, rows);
    });
    return groups;
  }, [graphQuery.data, nameById, selected]);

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
      title: '名称',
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
      title: '别名',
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
      title: '引用',
      dataIndex: 'refCount',
      key: 'refCount',
      width: 100,
      align: 'right',
      render: (refCount: number) => (
        <span className="font-mono tabular-nums text-foreground">{refCount}</span>
      ),
    },
    {
      title: '操作',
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
          在图中查看
        </Button>
      ),
    },
  ];

  if (!selectedBankId) {
    return (
      <PageShell title="实体星座" description="按库查看实体与关系" icon={Share2}>
        <NoBankState
          title="还没有记忆库，暂时没有实体星座"
          description="实体与关系按库统计：接入第一个智能体后会自动创建记忆库，星座图与实体列表随后出现在这里。"
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      title="实体星座"
      description="画布优先：实体、技能卡与记忆同图，悬停高亮一跳邻居，点击任意节点在右侧看层类型、内容与邻居。"
      icon={Share2}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to={bankHref(selectedBankId, 'entity-merge')}>
            <GitMerge className="h-4 w-4" aria-hidden />
            实体合并
          </Link>
        </Button>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="bd-card min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">关系星座</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                图内展示引用最高的实体与关系边；拖动平移、滚轮缩放
              </p>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              {compact(nodeCounts.entity)} 实体 · {compact(nodeCounts.skill)} 技能卡 ·{' '}
              {compact(graphQuery.data?.memories.length ?? 0)} 记忆 ·{' '}
              {compact(graphQuery.data?.relations.length ?? 0)} 关系
            </span>
          </header>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
            <span className="text-muted-foreground">节点</span>
            {[
              ['实体', nodeCounts.entity, CONSTELLATION_ENTITY_COLOR],
              ['技能卡', nodeCounts.skill, CONSTELLATION_SKILL_COLOR],
              ['世界事实', nodeCounts.worldFact, CONSTELLATION_MEMORY_COLORS.world_fact],
              ['经验', nodeCounts.experience, CONSTELLATION_MEMORY_COLORS.experience],
              ['观察', nodeCounts.observation, CONSTELLATION_MEMORY_COLORS.observation],
              ['心智模型', nodeCounts.mentalModel, CONSTELLATION_MEMORY_COLORS.mental_model],
            ].map(([label, count, color]: [string, number, string]) => (
              <span key={label} className="flex items-center gap-1.5">
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: color }}
                  aria-hidden
                />
                {label} <span className="font-mono">{count}</span>
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
            <span className="text-muted-foreground">记忆链接</span>
            {[
              ['temporal', '时序'],
              ['semantic', '语义'],
              ['entity', '实体'],
              ['causal', '因果'],
            ].map(([key, label]: [string, string]) => (
              <span key={key} className="flex items-center gap-1.5">
                <span
                  className="inline-block h-0.5 w-4 rounded-full"
                  style={{ backgroundColor: CONSTELLATION_FAMILY_COLORS[key] }}
                  aria-hidden
                />
                {label}{' '}
                {familyCounts[key] > 0 ? (
                  <span className="font-mono">{familyCounts[key]}</span>
                ) : (
                  <span className="text-muted-foreground/80">未构建</span>
                )}
              </span>
            ))}
            <span className="font-mono">
              实体关系 {entityLinkTotal} 条（画布边，relations）
            </span>
            <span className="text-muted-foreground/80">
              四族计数来自 memory_links，记忆链接不铺线
            </span>
            {unitLinkTotal === 0 && (
              <span className="flex flex-wrap items-center gap-1.5">
                链接层未构建（memory_links 0 行）
                <Button asChild variant="ghost" size="sm" className="h-auto px-0 text-xs underline">
                  <Link to="/ops">去运维与体量触发构建</Link>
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
            <h2 className="text-sm font-semibold text-foreground">选中节点</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              点击画布节点或下方表格，查看层类型、内容与一跳邻居
            </p>
          </div>

          {!selected ? (
            <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border bg-background/40 p-6 text-sm text-muted-foreground">
              <span>还没有选中节点。</span>
              <span>在星座图中点击实体、技能卡或记忆，这里会显示它的层类型、内容摘要与一跳邻居。</span>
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
                      ? `记忆 · ${NETWORK_LABELS[selected.network ?? ''] ?? selected.network ?? ''}`
                      : selected.kind === 'skill'
                        ? '技能卡'
                        : '实体'}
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
                  <div className="text-xs text-muted-foreground">内容摘要</div>
                  <p className="mt-1 line-clamp-6 text-sm leading-relaxed text-foreground">
                    {selected.content}
                  </p>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-border/70 bg-background/40 p-2">
                  <dt className="text-muted-foreground">
                    {selected.kind === 'memory' ? '引用实体' : '引用次数'}
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm text-foreground">
                    {selected.kind === 'memory' ? relationTotal : (selected.refCount ?? '—')}
                  </dd>
                </div>
                <div className="rounded-lg border border-border/70 bg-background/40 p-2">
                  <dt className="text-muted-foreground">
                    {selected.kind === 'memory' ? '图内度数' : '一跳关系'}
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm text-foreground">
                    {selected.kind === 'memory'
                      ? (selected.degree ?? relationTotal)
                      : relationTotal}
                  </dd>
                </div>
              </dl>

              <div className="rounded-lg border border-border/70 bg-background/40 p-2.5 text-xs">
                <span className="text-muted-foreground">来源：</span>
                <span className="text-foreground">
                  {selected.kind === 'memory'
                    ? `记忆网络 · ${NETWORK_LABELS[selected.network ?? ''] ?? selected.network ?? ''}`
                    : selected.kind === 'skill'
                      ? '技能卡（实体关系层）'
                      : '实体关系（relations 表）'}
                </span>
              </div>

              <div className="min-h-0 flex-1">
                <h3 className="text-xs font-medium text-muted-foreground">
                  {selected.kind === 'memory' ? '一跳邻居（提及实体）' : '关系'}
                </h3>
                {relationGroups.size === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    {selected.kind === 'memory'
                      ? '该记忆节点在当前图窗内没有提及实体。'
                      : '该实体在当前图窗内没有入选的关系边。'}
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
                  {selected.kind === 'memory' ? '在库内打开记忆' : '在库内打开实体与关系'}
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
            <h2 className="text-sm font-semibold text-foreground">实体表</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              按引用次数排序，可作为画布的检索索引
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
                placeholder="搜索实体名称"
                aria-label="搜索实体名称"
                className="w-56 pl-9"
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              搜索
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
              {getErrorMessage(entitiesQuery.error, '实体列表加载失败。')}
            </span>
            <Button variant="outline" size="sm" onClick={() => void entitiesQuery.refetch()}>
              重试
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
            locale={{ emptyText: '还没有实体：记忆写入后自动抽取' }}
          />
        )}
      </section>
    </PageShell>
  );
};

export default GlobalEntitiesPage;

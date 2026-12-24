import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { GitMerge, RefreshCw, Share2 } from 'lucide-react';
import type {
  EntityListItem,
  PageResult,
  RelationEdge,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import { bankHref } from '@client/src/components/memory/bank-views';
import ConstellationGraph from '@client/src/components/memory/ConstellationGraph';
import { useMemoryGraph } from '@client/src/components/memory/use-constellation-data';
import { listEntities } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';

/** 实体列表每页条数，与分页控件保持同一口径 */
const PAGE_SIZE = 10;

const FAMILY_LABELS: Record<string, string> = {
  temporal: '时序',
  semantic: '语义',
  entity: '实体',
  causal: '因果',
};

const TableSkeleton = ({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) => (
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

const BankEntitiesPage = () => {
  const { selectedBank, selectedBankId, loading: banksLoading } = useBanks();
  const { page, q, setPage, setFilter } = useBankViewState();
  const [keyword, setKeyword] = useState(q);

  const entitiesQuery = useQuery<PageResult<EntityListItem>>({
    queryKey: ['memory', 'entities', selectedBankId, page, q],
    enabled: Boolean(selectedBankId),
    queryFn: async (): Promise<PageResult<EntityListItem>> => {
      try {
        return await listEntities({
          bankId: selectedBankId,
          page,
          pageSize: PAGE_SIZE,
          keyword: q.length > 0 ? q : undefined,
        });
      } catch (err) {
        logger.error('加载实体列表失败', err);
        throw err;
      }
    },
    staleTime: 5 * 60 * 1_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  /** 关系表与星座图同源：都取统一图接口（edge-first，按端点引用度返回 top-N 无序对） */
  const graphQuery = useMemoryGraph(selectedBankId, false);

  const items: EntityListItem[] = entitiesQuery.data?.items ?? [];
  const total: number = entitiesQuery.data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const listError: string = entitiesQuery.isError
    ? getErrorMessage(entitiesQuery.error, '加载实体列表失败')
    : '';

  const nameById = useMemo<Map<string, string>>(() => {
    const map: Map<string, string> = new Map();
    (graphQuery.data?.entities ?? []).forEach((entity: EntityListItem) => {
      map.set(entity.id, entity.name);
    });
    (entitiesQuery.data?.items ?? []).forEach((entity: EntityListItem) => {
      map.set(entity.id, entity.name);
    });
    return map;
  }, [graphQuery.data, entitiesQuery.data]);

  const relations: RelationEdge[] = graphQuery.data?.relations ?? [];
  const graphEntityCount: number = graphQuery.data?.entities.length ?? 0;

  const applySearch = (): void => {
    setFilter({ q: keyword.trim(), page: 1 });
  };

  const refreshAll = (): void => {
    void entitiesQuery.refetch();
    void graphQuery.refetch();
  };

  if (!banksLoading && !selectedBankId) {
    return (
      <PageShell title="实体与关系" description="当前还没有可用的记忆库：先注册智能体，再回到这里查看实体与关系。">
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          暂无记忆库。
        </div>
      </PageShell>
    );
  }

  const renderEntityRows = () => {
    if (listError.length > 0) {
      return (
        <tr className="border-0">
          <td colSpan={4} className="py-6 text-center text-xs text-destructive">
            <span className="break-words">{listError}</span>
          </td>
        </tr>
      );
    }
    if (entitiesQuery.isPending) return <TableSkeleton rows={PAGE_SIZE} />;
    if (items.length === 0) {
      return (
        <tr className="border-0">
          <td colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
            {q.length > 0
              ? '当前关键词没有命中实体。'
              : '本库还没有实体：向本库写入记忆后，实体在这里出现。'}
          </td>
        </tr>
      );
    }
    return items.map((entity: EntityListItem) => (
      <tr
        key={entity.id}
        className="border-b border-border/60 last:border-0 hover:bg-accent/40"
      >
        <td className="min-w-[200px] py-2.5 pr-3">
          <span className="block max-w-[320px] break-words font-medium" title={entity.name}>
            {entity.name}
          </span>
          <span className="mt-0.5 block max-w-[320px] truncate font-mono text-xs text-muted-foreground">
            {entity.id}
          </span>
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3">
          {entity.isSkillCard ? (
            <Badge variant="outline" className="border-transparent bg-primary/15 text-primary">
              技能卡名
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">普通实体</span>
          )}
        </td>
        <td className="py-2.5 pr-3 text-right font-mono text-xs tabular-nums text-primary">
          {entity.refCount}
        </td>
        <td className="py-2.5 pr-3 text-right font-mono text-xs tabular-nums text-muted-foreground">
          {entity.aliases.length}
        </td>
      </tr>
    ));
  };

  return (
    <PageShell
      title="实体与关系"
      description={`${selectedBank?.name ?? '当前库'}的实体清单与实体间关系；关系图按端点引用度取前若干组。`}
      icon={Share2}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link to={bankHref(selectedBankId, 'entity-merge')}>
              <GitMerge className="h-4 w-4" aria-hidden />
              实体合并治理
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={refreshAll}
            disabled={entitiesQuery.isFetching || graphQuery.isFetching}
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
            刷新
          </Button>
        </div>
      }
    >
      {/* 搜索 + 实体列表 */}
      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-foreground">实体</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              名称、类型、引用次数与别名数；引用次数与图接口同口径。
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">共 {total} 个</span>
        </div>

        <form
          className="mb-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            applySearch();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="v3-entity-keyword">搜索</Label>
            <Input
              id="v3-entity-keyword"
              className="w-64"
              placeholder="实体名关键词，回车搜索"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" size="sm">
            搜索
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setKeyword('');
              setFilter({ q: '', page: 1 });
            }}
          >
            清空
          </Button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium">
                  名称
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  类型
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  引用次数
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  别名数
                </th>
              </tr>
            </thead>
            <tbody>{renderEntityRows()}</tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </Button>
          </div>
        </div>
      </section>

      {/* 关系星座图：与记忆星座图同引擎，数据由组件内部取统一图接口 */}
      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-foreground">关系星座</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              节点为入选关系的端点实体，边的粗细随端点引用度；拖动平移、滚轮缩放。
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {graphEntityCount} 个节点
          </span>
        </div>
        <ConstellationGraph bankId={selectedBankId} variant="entities" />
      </section>

      {/* 关系表：source → relationType → target */}
      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-foreground">关系</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              与上方星座图同源，按端点引用度返回前若干组关系（源 → 谓语 → 目标）。
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">{relations.length} 条</span>
        </div>

        {graphQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            <span className="min-w-0 break-words text-destructive">
              {getErrorMessage(graphQuery.error, '加载关系数据失败')}
            </span>
            <Button variant="outline" size="sm" onClick={() => void graphQuery.refetch()}>
              重试
            </Button>
          </div>
        ) : (
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead className="sticky top-0 bg-card">
                <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    源实体
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    关系
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    目标实体
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    族
                  </th>
                </tr>
              </thead>
              <tbody>
                {graphQuery.isPending ? (
                  <TableSkeleton rows={6} cols={4} />
                ) : relations.length === 0 ? (
                  <tr className="border-0">
                    <td colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
                      本库还没有实体关系。写入记忆后关系会随提取与建边出现。
                    </td>
                  </tr>
                ) : (
                  relations.map((edge: RelationEdge) => (
                    <tr
                      key={edge.id}
                      className="border-b border-border/60 last:border-0 hover:bg-accent/40"
                    >
                      <td className="min-w-[160px] py-2.5 pr-3">
                        <span className="block max-w-[240px] truncate" title={edge.src}>
                          {nameById.get(edge.src) ?? edge.src.slice(0, 8)}
                        </span>
                      </td>
                      <td className="min-w-[120px] py-2.5 pr-3 text-muted-foreground">
                        <span
                          className="block max-w-[200px] truncate"
                          title={edge.relationType ?? edge.relation}
                        >
                          {(edge.relationType ?? edge.relation).length > 0
                            ? (edge.relationType ?? edge.relation)
                            : '—'}
                        </span>
                      </td>
                      <td className="min-w-[160px] py-2.5 pr-3">
                        <span className="block max-w-[240px] truncate" title={edge.dst}>
                          {nameById.get(edge.dst) ?? edge.dst.slice(0, 8)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        {edge.linkFamily ? (
                          <Badge variant="secondary" className="text-xs">
                            {FAMILY_LABELS[edge.linkFamily] ?? edge.linkFamily}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </PageShell>
  );
};

export default BankEntitiesPage;

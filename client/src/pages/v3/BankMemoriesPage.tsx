import { useCallback, useMemo, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, Loader2, Search } from 'lucide-react';
import type {
  ContentRefFulltext,
  Experience,
  ListQuery,
  Observation,
  PageResult,
  Speaker,
  WorldFact,
} from '@shared/api.interface';
import { SPEAKER_LABELS } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import {
  listExperiences,
  listFacts,
  listObservations,
} from '@client/src/api/memory/networks';
import { getContentRefFulltext } from '@client/src/api/memory/console';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@client/src/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import {
  SpeakerBadge,
  SPEAKER_FILTER_OPTIONS,
} from '@client/src/components/memory/SpeakerBadge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';

const PAGE_SIZE = 10;

/** 三类记忆网络（心智模型不在本页） */
type NetworkTab = 'world_fact' | 'experience' | 'observation';

const NETWORK_TABS: { key: NetworkTab; label: string }[] = [
  { key: 'world_fact', label: '世界事实' },
  { key: 'experience', label: '经验' },
  { key: 'observation', label: '观察' },
];

const isNetworkTab = (value: string): value is NetworkTab =>
  value === 'world_fact' || value === 'experience' || value === 'observation';

const NETWORK_LABELS: Record<NetworkTab, string> = {
  world_fact: '世界事实',
  experience: '经验',
  observation: '观察',
};

const SPEAKER_LABEL_OF = (speaker: Speaker): string => SPEAKER_LABELS[speaker];

/** 三张网络表统一成一行视图，差异字段留空 */
interface MemoryRow {
  id: string;
  /** 事实/经验正文，观察为 statement */
  content: string;
  occurredAt: string | null;
  /** 事实/经验为入库时间，观察为陈述更新时间 */
  createdAt: string;
  /** 事实来源（source） */
  source: string | null;
  /** 经验来源智能体（agent） */
  agent: string | null;
  confidence: number | null;
  proofCount: number | null;
  /** M5 降级原文引用 id */
  refId: string | null;
  degraded: boolean;
  datePrecision: string | null;
  causedBy: string[];
  sourceIds: string[];
  /** v1.94.0 说话人归属（未标注为 null） */
  speaker: Speaker | null;
  context: string | null;
  tags: string[];
}

const isDegraded = (content: string, refId?: string | null): boolean =>
  (typeof refId === 'string' && refId !== '') || content.startsWith('[ref:');

const mapFacts = (items: WorldFact[]): MemoryRow[] =>
  items.map((it: WorldFact) => ({
    id: it.id,
    content: it.content,
    occurredAt: it.occurredAt,
    createdAt: it.createdAt,
    source: it.source,
    agent: null,
    confidence: null,
    proofCount: null,
    refId: it.refId ?? null,
    degraded: isDegraded(it.content, it.refId),
    datePrecision: it.datePrecision ?? null,
    causedBy: it.causedBy ?? [],
    sourceIds: [],
    speaker: it.speaker ?? null,
    context: it.context ?? null,
    tags: it.tags ?? [],
  }));

const mapExperiences = (items: Experience[]): MemoryRow[] =>
  items.map((it: Experience) => ({
    id: it.id,
    content: it.content,
    occurredAt: it.occurredAt,
    createdAt: it.createdAt,
    source: null,
    agent: it.agent,
    confidence: null,
    proofCount: null,
    refId: it.refId ?? null,
    degraded: isDegraded(it.content, it.refId),
    datePrecision: null,
    causedBy: [],
    sourceIds: [],
    speaker: it.speaker ?? null,
    context: it.context ?? null,
    tags: it.tags ?? [],
  }));

const mapObservations = (items: Observation[]): MemoryRow[] =>
  items.map((it: Observation) => ({
    id: it.id,
    content: it.statement,
    occurredAt: it.occurredAt,
    createdAt: it.updatedAt,
    source: null,
    agent: null,
    confidence: it.confidence,
    proofCount: it.proofCount,
    refId: null,
    degraded: false,
    datePrecision: null,
    causedBy: [],
    sourceIds: it.sourceIds ?? [],
    speaker: it.speaker ?? null,
    context: it.context ?? null,
    tags: it.tags ?? [],
  }));

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** 与真实表同构的加载骨架：列数、行高对齐，避免加载完布局跳动 */
const TableSkeletonRows = ({ rows = PAGE_SIZE }: { rows?: number }) => (
  <>
    {Array.from({ length: rows }).map((_v: unknown, rowIndex: number) => (
      <TableRow key={rowIndex} className="hover:bg-transparent">
        <TableCell className="py-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="mt-2 h-3 w-2/3" />
        </TableCell>
        <TableCell className="py-3">
          <Skeleton className="h-3 w-28" />
        </TableCell>
        <TableCell className="py-3">
          <Skeleton className="h-3 w-24" />
        </TableCell>
        <TableCell className="py-3">
          <Skeleton className="h-8 w-14" />
        </TableCell>
      </TableRow>
    ))}
  </>
);

/** 计数卡：标签走 sans 小字，数值走 mono */
const CountCard = ({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | null;
  hint: string;
}) => (
  <Card>
    <CardContent className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {value === null ? (
        <Skeleton className="mt-2 h-7 w-16" />
      ) : (
        <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{value}</p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </CardContent>
  </Card>
);

const MetaItem = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
    <dd className="mt-1 break-words text-sm">{children}</dd>
  </div>
);

const BankMemoriesPage = () => {
  const { selectedBankId: bankId, loading: banksLoading } = useBanks();
  const { subTab, page, q, speaker, setFilter, setSubTab, setPage } =
    useBankViewState();
  const tab: NetworkTab = isNetworkTab(subTab) ? subTab : 'world_fact';

  const [searchInput, setSearchInput] = useState<string>(q);
  const [detail, setDetail] = useState<MemoryRow | null>(null);

  /** 降级原文取回状态（只在详情弹窗内有效） */
  const [fulltext, setFulltext] = useState<ContentRefFulltext | null>(null);
  const [fulltextLoading, setFulltextLoading] = useState<boolean>(false);
  const [fulltextError, setFulltextError] = useState<string | null>(null);

  const listQuery = useQuery<PageResult<MemoryRow>>({
    queryKey: ['v3-memories', bankId, tab, page, q, speaker],
    enabled: bankId !== '',
    retry: false,
    queryFn: async (): Promise<PageResult<MemoryRow>> => {
      const query: ListQuery = {
        bankId,
        page,
        pageSize: PAGE_SIZE,
        keyword: q === '' ? undefined : q,
        speaker: speaker === '' ? undefined : speaker,
      };
      if (tab === 'world_fact') {
        const res = await listFacts(query);
        return { ...res, items: mapFacts(res.items) };
      }
      if (tab === 'experience') {
        const res = await listExperiences(query);
        return { ...res, items: mapExperiences(res.items) };
      }
      const res = await listObservations(query);
      return { ...res, items: mapObservations(res.items) };
    },
  });

  /** 三张网络的总条数：非当前 tab 各发一次 pageSize=1 查询取 total */
  const countsQuery = useQuery<Record<NetworkTab, number>>({
    queryKey: ['v3-memory-counts', bankId],
    enabled: bankId !== '',
    retry: false,
    queryFn: async (): Promise<Record<NetworkTab, number>> => {
      const base: ListQuery = { bankId, page: 1, pageSize: 1 };
      const [facts, experiences, observations] = await Promise.all([
        listFacts(base),
        listExperiences(base),
        listObservations(base),
      ]);
      return {
        world_fact: facts.total,
        experience: experiences.total,
        observation: observations.total,
      };
    },
  });

  const rows: MemoryRow[] = listQuery.data?.items ?? [];
  const total: number = listQuery.data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const countOf = (key: NetworkTab): number | null => {
    if (key === tab) {
      if (listQuery.data) return listQuery.data.total;
      return countsQuery.data ? countsQuery.data[key] : null;
    }
    return countsQuery.data ? countsQuery.data[key] : null;
  };

  const handleSearch = (): void => {
    const next: string = searchInput.trim();
    if (next === q) return;
    setFilter({ q: next, page: 1 });
  };

  const handleClearSearch = (): void => {
    setSearchInput('');
    if (q !== '' || speaker !== '') {
      setFilter({ q: '', speaker: '', page: 1 });
    }
  };

  const openDetail = (row: MemoryRow): void => {
    setDetail(row);
    setFulltext(null);
    setFulltextError(null);
  };

  const closeDetail = (): void => {
    setDetail(null);
    setFulltext(null);
    setFulltextError(null);
  };

  const loadFulltext = useCallback(async (): Promise<void> => {
    if (detail === null || detail.refId === null) return;
    setFulltextLoading(true);
    setFulltextError(null);
    try {
      const data: ContentRefFulltext = await getContentRefFulltext(detail.refId, bankId);
      setFulltext(data);
    } catch (err) {
      setFulltextError(getErrorMessage(err, '取回完整原文失败，请稍后重试'));
    } finally {
      setFulltextLoading(false);
    }
  }, [bankId, detail]);

  const metaCell = (row: MemoryRow): ReactNode => {
    if (tab === 'observation') {
      return (
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs tabular-nums">
            置信度 {(row.confidence ?? 0).toFixed(2)}
          </span>
          <span className="text-xs text-muted-foreground">
            {row.proofCount ?? 0} 条佐证
          </span>
        </div>
      );
    }
    const text: string | null = tab === 'world_fact' ? row.source : row.agent;
    return (
      <span className="block max-w-[200px] truncate font-mono text-xs" title={text ?? ''}>
        {text && text !== '' ? text : '—'}
      </span>
    );
  };

  const detailMeta = useMemo(() => {
    if (detail === null) return [];
    const items: { label: string; value: string }[] = [
      { label: '记忆 id', value: detail.id },
      { label: '网络', value: NETWORK_LABELS[tab] },
      { label: '发生时间', value: formatDateTime(detail.occurredAt) },
      { label: '入库 / 陈述时间', value: formatDateTime(detail.createdAt) },
    ];
    if (tab === 'world_fact') {
      items.push({ label: '来源', value: detail.source ?? '—' });
      items.push({ label: '日期精度', value: detail.datePrecision ?? '—' });
    }
    if (tab === 'experience') {
      items.push({ label: '来源智能体', value: detail.agent ?? '—' });
    }
    if (tab === 'observation') {
      items.push({ label: '置信度', value: (detail.confidence ?? 0).toFixed(2) });
      items.push({ label: '佐证条数', value: String(detail.proofCount ?? 0) });
    }
    items.push({
      label: '说话人',
      value: detail.speaker === null ? '未标注' : SPEAKER_LABEL_OF(detail.speaker),
    });
    items.push({ label: '上下文', value: detail.context ?? '—' });
    items.push({ label: '标签', value: detail.tags.join('、') || '—' });
    return items;
  }, [detail, tab]);

  /** 库列表还在加载或没选库：数据请求保持禁用，避免拿空 bankId 发请求 */
  const showBankHint: boolean = banksLoading || bankId === '';

  return (
    <PageShell
      title="记忆"
      description="三类记忆网络：世界事实 / 经验 / 观察"
      icon={Database}
    >
      {showBankHint ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {banksLoading ? '正在读取记忆库…' : '请先在页面顶部的记忆库选择器里选一个库。'}
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3" data-ai-section-type="card-stat">
            {NETWORK_TABS.map((item) => (
              <CountCard
                key={item.key}
                label={item.label}
                value={countOf(item.key)}
                hint={
                  item.key === tab
                    ? q === ''
                      ? '当前视图全部条目'
                      : '当前搜索匹配条数'
                    : '该网络全部条目'
                }
              />
            ))}
          </div>

          <Tabs
            value={tab}
            onValueChange={(value: string) => {
              if (isNetworkTab(value) && value !== tab) setSubTab(value);
            }}
          >
            <TabsList className="w-fit">
              {NETWORK_TABS.map((item) => (
                <TabsTrigger key={item.key} value={item.key} className="flex-none px-3">
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[14rem] max-w-sm flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={searchInput}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setSearchInput(event.target.value)
                }
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleSearch();
                  }
                }}
                placeholder="按内容关键词搜索，回车提交"
                aria-label="按关键词筛选记忆"
                className="h-9 pl-8"
              />
            </div>
            <Button variant="outline" size="sm" onClick={handleSearch}>
              搜索
            </Button>
            <div className="w-[150px]">
              <Select
                value={speaker === '' ? 'all' : speaker}
                onValueChange={(value: string) =>
                  setFilter({
                    speaker: value === 'all' ? '' : value,
                    page: 1,
                  })
                }
              >
                <SelectTrigger className="h-9" aria-label="按说话人筛选记忆">
                  <SelectValue placeholder="全部说话人" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部说话人</SelectItem>
                  {SPEAKER_FILTER_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {SPEAKER_LABEL_OF(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(q !== '' || speaker !== '') && (
              <Button variant="ghost" size="sm" onClick={handleClearSearch}>
                清除筛选
              </Button>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              当前网络共 <span className="font-mono tabular-nums">{total}</span> 条
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>内容</TableHead>
                  <TableHead className="w-[168px]">发生时间</TableHead>
                  <TableHead className="w-[190px]">
                    {tab === 'observation' ? '置信度 / 佐证' : '来源'}
                  </TableHead>
                  <TableHead className="w-[72px]">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listQuery.isLoading ? (
                  <TableSkeletonRows />
                ) : listQuery.isError ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={4} className="py-10 text-center whitespace-normal">
                      <p className="text-sm text-destructive">
                        {getErrorMessage(listQuery.error, '加载记忆列表失败')}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-3"
                        disabled={listQuery.isFetching}
                        onClick={() => void listQuery.refetch()}
                      >
                        重试
                      </Button>
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={4} className="py-12 text-center whitespace-normal">
                      <p className="text-sm text-muted-foreground">
                        {q === ''
                          ? `${NETWORK_LABELS[tab]}网络还没有条目。`
                          : '没有匹配该关键词的条目，换个关键词或清除筛选。'}
                      </p>
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((row: MemoryRow) => (
                    <TableRow key={row.id}>
                      <TableCell className="py-3 whitespace-normal">
                        <div className="flex flex-wrap items-start gap-1.5">
                          <SpeakerBadge speaker={row.speaker} />
                          {row.degraded && (
                            <Badge
                              variant="outline"
                              className="shrink-0 border-transparent bg-warning/15 font-mono text-[11px] text-warning"
                            >
                              降级原文
                            </Badge>
                          )}
                          <p
                            className="line-clamp-2 max-w-[520px] min-w-0 text-sm leading-snug"
                            title={row.content}
                          >
                            {row.content}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell className="py-3 align-top">
                        <div className="flex flex-col font-mono text-xs tabular-nums">
                          <span>{formatDateTime(row.occurredAt)}</span>
                          <span className="text-muted-foreground">
                            入库 {formatDateTime(row.createdAt)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="py-3 align-top">{metaCell(row)}</TableCell>
                      <TableCell className="py-3 align-top">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`查看记忆详情：${clip(row.content, 20)}`}
                          onClick={() => openDetail(row)}
                        >
                          详情
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              第 <span className="font-mono tabular-nums">{page}</span> /{' '}
              <span className="font-mono tabular-nums">{totalPages}</span> 页，共{' '}
              <span className="font-mono tabular-nums">{total}</span> 条，每页 {PAGE_SIZE} 条
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || listQuery.isFetching}
                onClick={() => setPage(page - 1)}
              >
                上一页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages || listQuery.isFetching}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </Button>
            </div>
          </div>

          <Dialog
            open={detail !== null}
            onOpenChange={(open: boolean) => {
              if (!open) closeDetail();
            }}
          >
            <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
              <DialogHeader>
                <DialogTitle>记忆详情</DialogTitle>
                <DialogDescription>{NETWORK_LABELS[tab]}网络</DialogDescription>
              </DialogHeader>

              {detail !== null && (
                <div className="flex flex-col gap-4">
                  <div>
                    <div className="mb-2 flex items-center gap-2">
                      <h3 className="text-xs font-medium text-muted-foreground">正文全文</h3>
                      <SpeakerBadge speaker={detail.speaker} />
                    </div>
                    <p className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap">
                      {detail.content}
                    </p>
                  </div>

                  <dl className="grid gap-2 sm:grid-cols-2">
                    {detailMeta.map((item) => (
                      <MetaItem key={item.label} label={item.label}>
                        {item.value}
                      </MetaItem>
                    ))}
                  </dl>

                  {tab === 'world_fact' && detail.causedBy.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                        因果关系（causedBy）
                      </h3>
                      <ul className="flex flex-col gap-1 text-sm">
                        {detail.causedBy.map((item: string, index: number) => (
                          <li key={`${index}-${item}`} className="break-words">
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {tab === 'observation' && (
                    <div>
                      <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                        吸收来源（sourceIds）
                      </h3>
                      {detail.sourceIds.length === 0 ? (
                        <p className="text-sm text-muted-foreground">该观察没有登记源记忆。</p>
                      ) : (
                        <ul className="flex flex-col gap-1 font-mono text-xs">
                          {detail.sourceIds.map((item: string) => (
                            <li key={item} className="break-all">
                              {item}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {detail.degraded && detail.refId !== null && (
                    <div className="flex flex-col gap-2 border-t border-border pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">这是一条降级原文记录</p>
                          <p className="mt-0.5 font-mono text-xs break-all text-muted-foreground">
                            refId {detail.refId}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={fulltextLoading}
                          onClick={() => void loadFulltext()}
                        >
                          {fulltextLoading && <Loader2 className="animate-spin" aria-hidden />}
                          取回完整原文
                        </Button>
                      </div>
                      {fulltextError !== null && (
                        <p className="text-sm text-destructive">{fulltextError}</p>
                      )}
                      {fulltext !== null && (
                        <div className="max-h-[50vh] overflow-y-auto rounded-lg border bg-muted/30 p-3">
                          <p className="mb-2 font-mono text-xs text-muted-foreground">
                            {fulltext.charCount.toLocaleString()} 字符，
                            约 {fulltext.tokenEstimate.toLocaleString()} tokens
                          </p>
                          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
                            {fulltext.fulltext}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </DialogContent>
          </Dialog>
        </>
      )}
    </PageShell>
  );
};

export default BankMemoriesPage;

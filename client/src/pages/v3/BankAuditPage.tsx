import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Loader2, ScrollText, Search } from 'lucide-react';
import type {
  PageResult,
  RetainAudit,
  RetryDegradedResult,
  SourceTimelineEvent,
  SourceTimelineResponse,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import AuditStatusBadge from '@client/src/components/memory/AuditStatusBadge';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  getSourceTimeline,
  listAudit,
  retryDegraded,
} from '@client/src/api/memory/console';
import { formatDateTimeFull } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';
import {
  AuditChannelFilter,
  AuditDateRangeFilter,
  rangeToIso,
  type AuditChannelValue,
  type DateRangeValue,
} from './audit-filters';

const PAGE_SIZE = 20;
const DIGEST_LIMIT = 90;
const DETAIL_LIMIT = 60;

const STATUS_FILTERS = [
  'all',
  'ok',
  'degraded',
  'failed',
  'processing',
  'extracting',
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

const STATUS_LABELS: Record<StatusFilter, string> = {
  all: '全部状态',
  ok: '成功',
  degraded: '降级',
  failed: '失败',
  processing: '排队中',
  extracting: '提取中',
};

const isStatusFilter = (value: string): value is StatusFilter =>
  (STATUS_FILTERS as readonly string[]).includes(value);

const EVENT_LABELS: Record<SourceTimelineEvent['type'], string> = {
  retain: '写入',
  consolidation: '巩固运行',
  invalidated: '撤回存档',
};

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const AuditSkeletonRows = () => (
  <>
    {Array.from({ length: 6 }).map((_, rowIndex: number) => (
      <tr key={rowIndex} className="border-b border-border/60 last:border-0">
        {Array.from({ length: 6 }).map((__, colIndex: number) => (
          <td key={colIndex} className="py-2.5 pr-3">
            <Skeleton className="h-4 w-full" />
          </td>
        ))}
      </tr>
    ))}
  </>
);

/** 降级重试结果的一句话摘要（只陈述接口返回值，不补充推断） */
const describeRetry = (result: RetryDegradedResult): string => {
  const processed = result.processed;
  if (processed === null) {
    return result.remaining > 0
      ? `当前没有可立即重试的降级块，还有 ${result.remaining} 条降级记录待处理。`
      : '当前没有待重试的降级块。';
  }
  const tail: string = result.stillDegraded
    ? '本次处理后仍未完全提取，可再次重试'
    : '本次处理已提取完成';
  return `已处理来源「${processed.source}」的 ${processed.chunkCount} 块：事实 ${processed.facts} 条、经验 ${processed.experiences} 条、实体 ${processed.entities} 个、关系 ${processed.relations} 条；${tail}，剩余 ${result.remaining} 条降级记录。`;
};

const BankAuditPage = () => {
  const { selectedBank, selectedBankId, loading: banksLoading } = useBanks();
  const { subTab, page, q, setFilter, setPage } = useBankViewState();
  const queryClient = useQueryClient();

  const status: StatusFilter = isStatusFilter(subTab) ? subTab : 'all';
  const [range, setRange] = useState<DateRangeValue>({ from: undefined, to: undefined });
  const [channel, setChannel] = useState<AuditChannelValue>('all');
  const [keyword, setKeyword] = useState<string>(q);
  const [timelineSource, setTimelineSource] = useState<string | null>(null);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<{ id: string; message: string } | null>(
    null,
  );

  // URL 是关键词的事实源：后退/侧栏返回时把输入框同步回去
  useEffect(() => {
    setKeyword(q);
  }, [q]);

  const bankReady = selectedBankId !== '';

  /** 时间窗只取自然日：起点 00:00:00，终点 23:59:59.999；清空的一侧不传 */
  const isoRange = useMemo(() => rangeToIso(range), [range]);

  const auditQuery = useQuery<PageResult<RetainAudit>>({
    queryKey: [
      'v3-bank-audit',
      selectedBankId,
      page,
      status,
      isoRange.from ?? '',
      isoRange.to ?? '',
      channel,
    ],
    enabled: bankReady,
    queryFn: async (): Promise<PageResult<RetainAudit>> => {
      try {
        return await listAudit({
          bankId: selectedBankId,
          page,
          pageSize: PAGE_SIZE,
          status: status === 'all' ? undefined : status,
          from: isoRange.from,
          to: isoRange.to,
          channel: channel === 'all' ? undefined : channel,
        });
      } catch (err) {
        logger.error('加载写入审计失败', err);
        throw err;
      }
    },
  });

  const timelineQuery = useQuery<SourceTimelineResponse>({
    queryKey: ['v3-source-timeline', selectedBankId, timelineSource],
    enabled: bankReady && timelineSource !== null,
    queryFn: (): Promise<SourceTimelineResponse> =>
      getSourceTimeline(selectedBankId, timelineSource ?? ''),
  });

  const retryMutation = useMutation<RetryDegradedResult, unknown, string>({
    mutationFn: () => retryDegraded(selectedBankId),
    retry: false,
    onSuccess: (result: RetryDegradedResult) => {
      setRetryError(null);
      setRetryNotice(describeRetry(result));
      void queryClient.invalidateQueries({
        queryKey: ['v3-bank-audit', selectedBankId],
      });
    },
    onError: (err: unknown, auditId: string) => {
      logger.error('重试降级块失败', err);
      setRetryNotice(null);
      setRetryError({
        id: auditId,
        message: getErrorMessage(err, '重试降级块失败'),
      });
    },
  });

  const timeline: SourceTimelineResponse | undefined = timelineQuery.data;

  const items: RetainAudit[] = auditQuery.data?.items ?? [];
  const total: number = auditQuery.data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const loading: boolean = auditQuery.isPending;
  const listError: string | null = auditQuery.isError
    ? getErrorMessage(auditQuery.error, '加载写入审计失败')
    : null;
  const filtered: boolean =
    status !== 'all' ||
    q !== '' ||
    range.from !== undefined ||
    range.to !== undefined ||
    channel !== 'all';

  /** 审计接口只支持状态过滤，关键词按当前页结果做字面过滤（页脚已注明口径） */
  const rows: RetainAudit[] = useMemo(() => {
    const needle: string = q.trim().toLowerCase();
    if (needle === '') return items;
    return items.filter((item: RetainAudit) => {
      const haystack: string = [
        item.source,
        item.rawDigest,
        item.detail ?? '',
        item.id,
        item.hash,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [items, q]);

  const submitKeyword = (): void => {
    setFilter({ q: keyword.trim(), page: 1 });
  };

  const clearFilters = (): void => {
    setRetryNotice(null);
    setRange({ from: undefined, to: undefined });
    setChannel('all');
    setFilter({ subTab: 'all', q: '', page: 1 });
  };

  const handleRetry = (auditId: string): void => {
    setRetryError(null);
    setRetryNotice(null);
    retryMutation.mutate(auditId);
  };

  if (!banksLoading && !bankReady) {
    return (
      <PageShell
        title="审计"
        description="本库 retain 受理记录与降级重试。"
        icon={ScrollText}
      >
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          当前还没有可用的记忆库：先注册智能体，再回到这里查看写入审计。
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="审计"
      description="本库 retain 受理记录与降级重试。"
      icon={ScrollText}
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setRetryNotice(null);
            void auditQuery.refetch();
          }}
          disabled={!bankReady || auditQuery.isFetching}
        >
          刷新
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={status}
          onValueChange={(value: string) => {
            if (!isStatusFilter(value)) return;
            setRetryNotice(null);
            setFilter({ subTab: value, page: 1 });
          }}
        >
          <SelectTrigger size="sm" className="min-w-[150px]" aria-label="按状态筛选">
            <SelectValue placeholder="全部状态" />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((value: StatusFilter) => (
              <SelectItem key={value} value={value}>
                {STATUS_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <AuditDateRangeFilter
          value={range}
          onChange={(next: DateRangeValue) => {
            setRetryNotice(null);
            setRange(next);
            setPage(1);
          }}
        />

        <AuditChannelFilter
          value={channel}
          onChange={(next: AuditChannelValue) => {
            setRetryNotice(null);
            setChannel(next);
            setPage(1);
          }}
        />

        <div className="relative w-full sm:ml-auto sm:w-[280px]">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={keyword}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setKeyword(event.target.value)
            }
            onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') submitKeyword();
            }}
            placeholder="按来源、摘要或详情搜索"
            aria-label="按来源、摘要或详情搜索（回车提交）"
            className="pl-8"
          />
        </div>
        <Button variant="outline" size="sm" onClick={submitKeyword}>
          搜索
        </Button>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            清除筛选
          </Button>
        )}
      </div>

      {retryNotice !== null && (
        <div
          role="status"
          className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm text-success"
        >
          {retryNotice}
        </div>
      )}

      {listError !== null ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="min-w-0 break-words text-destructive">{listError}</span>
          <Button variant="outline" size="sm" onClick={() => void auditQuery.refetch()}>
            重试
          </Button>
        </div>
      ) : (
        <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                  <th scope="col" className="w-[190px] py-2 pr-3 font-medium">
                    时间
                  </th>
                  <th scope="col" className="w-[110px] py-2 pr-3 font-medium">
                    状态
                  </th>
                  <th scope="col" className="w-[190px] py-2 pr-3 font-medium">
                    来源
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    摘要
                  </th>
                  <th scope="col" className="w-[220px] py-2 pr-3 font-medium">
                    详情
                  </th>
                  <th scope="col" className="w-[130px] py-2 pr-3 font-medium">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <AuditSkeletonRows />
                ) : rows.length === 0 ? (
                  <tr className="border-0">
                    <td colSpan={6} className="py-8 text-center text-xs text-muted-foreground">
                      {filtered
                        ? '当前筛选没有命中记录，清除筛选可看本库完整写入时间线。'
                        : '本库还没有 retain 受理记录。'}
                    </td>
                  </tr>
                ) : (
                  rows.map((item: RetainAudit) => {
                    const retrying: boolean =
                      retryMutation.isPending && retryMutation.variables === item.id;
                    const rowRetryError: string | null =
                      retryError !== null && retryError.id === item.id
                        ? retryError.message
                        : null;
                    return (
                      <tr
                        key={item.id}
                        className="border-b border-border/60 align-top last:border-0 hover:bg-accent/40"
                      >
                        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                          {formatDateTimeFull(item.createdAt)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <AuditStatusBadge status={item.status} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-auto min-h-0 max-w-full justify-start gap-1 px-0 py-0 font-mono text-xs text-muted-foreground hover:text-primary"
                            onClick={() => setTimelineSource(item.source)}
                            title={`查看来源「${item.source}」的写入轨迹`}
                          >
                            <History className="h-3.5 w-3.5" aria-hidden />
                            <span className="max-w-[150px] truncate">{item.source}</span>
                          </Button>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="break-words" title={item.rawDigest}>
                            {clip(item.rawDigest, DIGEST_LIMIT)}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {item.detail !== null ? (
                            <span className="break-words" title={item.detail}>
                              {clip(item.detail, DETAIL_LIMIT)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          {item.status === 'degraded' ? (
                            <div className="flex flex-col gap-1">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleRetry(item.id)}
                                disabled={retryMutation.isPending}
                              >
                                {retrying ? (
                                  <Loader2 className="animate-spin" aria-hidden />
                                ) : null}
                                重试降级块
                              </Button>
                              {rowRetryError !== null && (
                                <span className="text-xs break-words text-destructive">
                                  {rowRetryError}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <span className="font-mono text-xs text-muted-foreground">
              共 {total} 条 · 每页 {PAGE_SIZE} 条 · 第 {page} / {totalPages} 页
            </span>
            <div className="flex gap-2">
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
          <p className="mt-2 text-xs text-muted-foreground">
            状态、时间窗与通道由接口筛选；关键词按当前页结果做字面匹配，翻页后可继续搜索。
          </p>
        </section>
      )}

      <Dialog
        open={timelineSource !== null}
        onOpenChange={(next: boolean) => {
          if (!next) setTimelineSource(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>来源写入轨迹</DialogTitle>
            <DialogDescription className="break-words">
              {timelineSource !== null ? `来源「${timelineSource}」` : ''}
              在本库的写入、巩固与撤回记录。
            </DialogDescription>
          </DialogHeader>

          {timelineQuery.isPending ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : timelineQuery.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
              <span className="break-words text-destructive">
                {getErrorMessage(timelineQuery.error, '加载来源时间线失败')}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void timelineQuery.refetch()}
              >
                重试
              </Button>
            </div>
          ) : timeline === undefined ? null : (
            <div className="flex max-h-[60vh] flex-col gap-4 overflow-auto">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  { label: '写入', value: timeline.summary.retains },
                  { label: '降级', value: timeline.summary.degraded },
                  { label: '在途', value: timeline.summary.inFlight },
                  { label: '巩固', value: timeline.summary.consolidations },
                  { label: '撤回', value: timeline.summary.invalidated },
                ].map((cell) => (
                  <div key={cell.label} className="rounded-xl border border-border bg-card p-3">
                    <div className="font-mono text-lg font-semibold tabular-nums">
                      {cell.value}
                    </div>
                    <div className="text-xs text-muted-foreground">{cell.label}</div>
                  </div>
                ))}
              </div>

              {timeline.events.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border bg-background/40 px-4 py-6 text-center text-xs text-muted-foreground">
                  该来源还没有可展示的写入轨迹。
                </p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {timeline.events.map((event: SourceTimelineEvent, index: number) => (
                    <li
                      key={`${event.at}-${index}`}
                      className="flex flex-col gap-1 rounded-xl border border-border bg-card px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">
                          {formatDateTimeFull(event.at)}
                        </span>
                        <span className="text-sm font-medium">{EVENT_LABELS[event.type]}</span>
                        <span className="text-sm break-words">{event.title}</span>
                      </div>
                      {event.detail !== null && (
                        <p className="break-words font-mono text-xs text-muted-foreground">
                          {clip(event.detail, 240)}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};

export default BankAuditPage;

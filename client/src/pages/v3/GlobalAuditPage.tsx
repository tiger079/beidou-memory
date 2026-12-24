import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, RefreshCw, Search } from 'lucide-react';
import type { BankListItem, RetainAudit } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import NoBankState from '@client/src/components/memory/NoBankState';
import AuditStatusBadge from '@client/src/components/memory/AuditStatusBadge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { listBanks } from '@client/src/api/memory/banks';
import { listAudit } from '@client/src/api/memory/console';
import { formatDateTime } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';
import {
  AuditChannelFilter,
  AuditDateRangeFilter,
  rangeToIso,
  type AuditChannelValue,
  type DateRangeValue,
} from './audit-filters';

const MAX_AUDIT_BANKS = 8;
const PAGE_SIZE = 12;
const DIGEST_LIMIT = 80;
const DETAIL_LIMIT = 60;

const STATUS_FILTERS = ['all', 'ok', 'degraded', 'failed', 'processing', 'extracting'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

const STATUS_LABELS: Record<StatusFilter, string> = {
  all: '全部状态',
  ok: '成功',
  degraded: '降级',
  failed: '失败',
  processing: '排队中',
  extracting: '提取中',
};

const BANK_ALL = 'all';

const isStatusFilter = (value: string): value is StatusFilter =>
  (STATUS_FILTERS as readonly string[]).includes(value);

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const TableSkeletonRows = ({ cols, rows = PAGE_SIZE }: { cols: number; rows?: number }) => (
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

const SummaryCard = ({ label, value, hint }: { label: string; value: number; hint: string }) => (
  <div className="bd-card rounded-2xl border border-border bg-card p-4">
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">{value}</div>
    <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
  </div>
);

const GlobalAuditPage = () => {
  const queryClient = useQueryClient();
  const [bankFilter, setBankFilter] = useState<string>(BANK_ALL);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [range, setRange] = useState<DateRangeValue>({ from: undefined, to: undefined });
  const [channel, setChannel] = useState<AuditChannelValue>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const banksQuery = useQuery<BankListItem[]>({
    queryKey: ['global-audit-banks'],
    queryFn: () => listBanks(),
  });

  /** 时间窗只取自然日：起点 00:00:00，终点 23:59:59.999；清空的一侧不传 */
  const isoRange = useMemo(() => rangeToIso(range), [range]);

  const auditQuery = useQuery<RetainAudit[]>({
    queryKey: [
      'global-audit-records',
      bankFilter,
      statusFilter,
      isoRange.from ?? '',
      isoRange.to ?? '',
      channel,
      banksQuery.data?.length ?? 0,
    ],
    enabled: banksQuery.isSuccess,
    queryFn: async (): Promise<RetainAudit[]> => {
      const all: BankListItem[] = banksQuery.data ?? [];
      const target: BankListItem[] =
        bankFilter === BANK_ALL
          ? all.slice(0, MAX_AUDIT_BANKS)
          : all.filter((bank: BankListItem) => bank.id === bankFilter);
      const status: string | undefined = statusFilter === 'all' ? undefined : statusFilter;
      const pages = await Promise.all(
        target.map((bank: BankListItem) =>
          listAudit({
            bankId: bank.id,
            page: 1,
            pageSize: 20,
            status,
            from: isoRange.from,
            to: isoRange.to,
            channel: channel === 'all' ? undefined : channel,
          }),
        ),
      );
      const merged: RetainAudit[] = pages.reduce<RetainAudit[]>(
        (acc: RetainAudit[], result) => acc.concat(result.items),
        [],
      );
      merged.sort(
        (a: RetainAudit, b: RetainAudit) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      return merged;
    },
  });

  const bankNameById = useMemo(() => {
    const map: Map<string, string> = new Map();
    (banksQuery.data ?? []).forEach((bank: BankListItem) => map.set(bank.id, bank.name));
    return map;
  }, [banksQuery.data]);

  const banks: BankListItem[] = banksQuery.data ?? [];
  const noBanks: boolean = banksQuery.isSuccess && banks.length === 0;
  const records: RetainAudit[] = auditQuery.data ?? [];

  const filtered = useMemo<RetainAudit[]>(() => {
    const needle = search.trim().toLowerCase();
    if (needle.length === 0) return records;
    return records.filter((row: RetainAudit) => {
      const bankName = bankNameById.get(row.bankId) ?? '';
      return `${row.source} ${row.rawDigest} ${row.id} ${bankName}`
        .toLowerCase()
        .includes(needle);
    });
  }, [records, search, bankNameById]);

  const summary = useMemo(() => {
    const cutoff = Date.now() - 86_400_000;
    const recent = records.filter(
      (row: RetainAudit) => new Date(row.createdAt).getTime() >= cutoff,
    );
    return {
      writes: recent.length,
      degraded: recent.filter((row: RetainAudit) => row.status === 'degraded').length,
      failed: recent.filter((row: RetainAudit) => row.status === 'failed').length,
    };
  }, [records]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const refreshAll = (): void => {
    void banksQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['global-audit-records'] });
  };

  const filteredActive: boolean =
    bankFilter !== BANK_ALL ||
    statusFilter !== 'all' ||
    search.length > 0 ||
    range.from !== undefined ||
    range.to !== undefined ||
    channel !== 'all';

  const clearFilters = (): void => {
    setBankFilter(BANK_ALL);
    setStatusFilter('all');
    setRange({ from: undefined, to: undefined });
    setChannel('all');
    setSearch('');
    setPage(1);
    setExpandedId(null);
  };
  const truncatedHint: boolean = bankFilter === BANK_ALL && banks.length > MAX_AUDIT_BANKS;

  const errorMessage: string = banksQuery.isError
    ? getErrorMessage(banksQuery.error, '加载记忆库列表失败')
    : auditQuery.isError
      ? getErrorMessage(auditQuery.error, '加载写入审计失败')
      : '';

  const renderBody = () => {
    if (banksQuery.isPending || auditQuery.isPending) return <TableSkeletonRows cols={6} />;
    if (errorMessage.length > 0) {
      return (
        <tr className="border-0">
          <td colSpan={6} className="py-6 text-center text-xs text-destructive">
            {errorMessage}
          </td>
        </tr>
      );
    }
    if (pageRows.length === 0) {
      return (
        <tr className="border-0">
          <td colSpan={6} className="py-10 text-center text-xs text-muted-foreground">
            {filteredActive ? '当前筛选没有命中记录，清空筛选后可看到完整时间线。' : '还没有任何写入审计记录。'}
          </td>
        </tr>
      );
    }
    return pageRows.map((item: RetainAudit) => {
      const expanded = expandedId === item.id;
      return [
          <tr
            key={item.id}
            tabIndex={0}
            aria-expanded={expanded}
            className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-accent/40"
            onClick={() => setExpandedId(expanded ? null : item.id)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              setExpandedId(expanded ? null : item.id);
            }}
          >
            <td className="whitespace-nowrap py-2.5 pl-4 pr-3 font-mono text-xs text-muted-foreground">
              {formatDateTime(item.createdAt)}
            </td>
            <td className="min-w-[200px] py-2.5 pr-3">
              <div className="flex items-center gap-2">
                <ChevronRight
                  className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
                    expanded ? 'rotate-90' : ''
                  }`}
                  aria-hidden
                />
                <span className="break-words font-mono text-xs text-foreground">{item.source}</span>
              </div>
            </td>
            <td className="min-w-[140px] py-2.5 pr-3 break-words text-sm">
              {bankNameById.get(item.bankId) ?? item.bankId.slice(0, 8)}
            </td>
            <td className="py-2.5 pr-3">
              <AuditStatusBadge status={item.status} />
            </td>
            <td className="min-w-[220px] py-2.5 pr-3">
              <span className="break-words text-xs text-foreground" title={item.rawDigest}>
                {clip(item.rawDigest, DIGEST_LIMIT)}
              </span>
            </td>
            <td className="min-w-[180px] py-2.5 pr-3 text-xs text-muted-foreground">
              {item.detail ? (
                <span title={item.detail}>{clip(item.detail, DETAIL_LIMIT)}</span>
              ) : (
                '—'
              )}
            </td>
          </tr>,
          expanded ? (
            <tr key={`${item.id}-detail`} className="bg-muted/20">
              <td colSpan={6} className="px-4 py-3">
                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
                  <div className="space-y-2">
                    <div>
                      <div className="text-xs text-muted-foreground">审计 ID</div>
                      <p className="mt-0.5 break-all font-mono text-xs">{item.id}</p>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">原文摘要</div>
                      <p className="mt-0.5 break-words text-sm">{item.rawDigest}</p>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">明细</div>
                      <p className="mt-0.5 break-words font-mono text-xs text-foreground/90">
                        {item.detail ?? '—'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-start gap-2 lg:items-end">
                    <span className="break-all font-mono text-xs text-muted-foreground">
                      {item.bankId} · {item.status}
                    </span>
                  </div>
                </div>
              </td>
            </tr>
          ) : null,
      ];
    });
  };

  return (
    <PageShell
      title="写入审计"
      description="跨库的 retain 受理记录：每条写入回答是谁写的、什么时候写的、通过哪个来源写的。"
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={refreshAll}
          disabled={banksQuery.isFetching || auditQuery.isFetching}
        >
          <RefreshCw className="h-4 w-4" aria-hidden />
          刷新
        </Button>
      }
    >
      {noBanks && (
        <NoBankState
          title="还没有记忆库，暂时没有写入审计"
          description="写入审计按库记录 retain 受理与降级重试：接入第一个智能体后会自动建库，受理记录随后出现在这里。"
        />
      )}

      {errorMessage.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="min-w-0 break-words text-destructive">{errorMessage}</span>
          <Button variant="outline" size="sm" onClick={refreshAll}>
            重试
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3" data-ai-section-type="card-stat">
        <SummaryCard label="24h 写入次数" value={summary.writes} hint="本次加载到的最近记录" />
        <SummaryCard label="24h 降级数" value={summary.degraded} hint="原文已降级保存" />
        <SummaryCard label="24h 失败数" value={summary.failed} hint="需要重试或排查" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={bankFilter}
          onValueChange={(value: string) => {
            setBankFilter(value);
            setPage(1);
          }}
        >
          <SelectTrigger size="sm" className="min-w-[180px]" aria-label="按库筛选">
            <SelectValue placeholder="全部库" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={BANK_ALL}>全部库</SelectItem>
            {banks.map((bank: BankListItem) => (
              <SelectItem key={bank.id} value={bank.id}>
                {bank.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={statusFilter}
          onValueChange={(value: string) => {
            if (isStatusFilter(value)) {
              setStatusFilter(value);
              setPage(1);
            }
          }}
        >
          <SelectTrigger size="sm" className="min-w-[140px]" aria-label="按状态筛选">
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
            setRange(next);
            setPage(1);
            setExpandedId(null);
          }}
        />

        <AuditChannelFilter
          value={channel}
          onChange={(next: AuditChannelValue) => {
            setChannel(next);
            setPage(1);
            setExpandedId(null);
          }}
        />

        {filteredActive ? (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            清除筛选
          </Button>
        ) : null}

        <div className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
              setExpandedId(null);
            }}
            placeholder="搜索来源、摘要或审计 ID"
            aria-label="搜索审计"
            className="pl-9"
          />
        </div>

        <span className="font-mono text-xs text-muted-foreground">
          {filtered.length} 条
        </span>
        {truncatedHint && (
          <span className="text-xs text-muted-foreground">
            仅展示前 {MAX_AUDIT_BANKS} 个库，请选择具体库
          </span>
        )}
      </div>

      <section className="bd-card overflow-hidden rounded-2xl border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                {['时间', '来源', '库名', '状态', '摘要', '详情'].map((label: string) => (
                  <th key={label} scope="col" className="py-2.5 pl-4 pr-3 font-medium last:pr-4">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{renderBody()}</tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          <span>点击任意行展开明细</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={currentPage <= 1}
              onClick={() => {
                setPage(currentPage - 1);
                setExpandedId(null);
              }}
            >
              上一页
            </Button>
            <span className="font-mono">
              {currentPage}/{totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={currentPage >= totalPages}
              onClick={() => {
                setPage(currentPage + 1);
                setExpandedId(null);
              }}
            >
              下一页
            </Button>
          </div>
        </div>
      </section>
    </PageShell>
  );
};

export default GlobalAuditPage;

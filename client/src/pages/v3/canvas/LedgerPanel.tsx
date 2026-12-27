import { useMemo, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import type {
  LedgerHistoryResult,
  LedgerListItem,
  LedgerListResult,
  LedgerRevisionItem,
  LedgerView,
} from '@shared/api.interface';
import {
  getLedger,
  listLedgerHistory,
  listLedgers,
} from '@client/src/api/memory/canvas';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Markdown } from '@client/src/components/ui/markdown';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import LedgerHistoryList from './LedgerHistoryList';
import LedgerWriteForm from './LedgerWriteForm';

const HISTORY_LIMIT = 50;
const DEFAULT_WINDOW = 'default';

const handleChange =
  (setter: (value: string) => void) =>
  (event: ChangeEvent<HTMLInputElement>): void => {
    setter(event.target.value);
  };

const SummaryTile = ({
  label,
  value,
  hint,
  valueClassName,
  children,
}: {
  label: string;
  value: string;
  hint: string;
  valueClassName?: string;
  children?: ReactNode;
}) => (
  <div className="bd-card flex flex-col rounded-2xl border border-border bg-card px-4 py-3">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    <p
      className={
        valueClassName ?? 'mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground'
      }
    >
      {value}
    </p>
    {children}
    <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
  </div>
);

/** 与「摘要四格 + 内容块 + 写入表单 + 历史五行」同构的骨架，避免加载完跳版 */
const LedgerPanelSkeleton = () => (
  <div className="flex flex-col gap-4">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_v: unknown, index: number) => (
        <div key={index} className="rounded-2xl border border-border bg-card px-4 py-3">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="mt-2 h-7 w-24" />
          <Skeleton className="mt-2 h-3 w-20" />
        </div>
      ))}
    </div>
    <Skeleton className="h-32 w-full rounded-2xl" />
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-9 w-28" />
    </div>
    <div className="flex flex-col gap-2">
      <Skeleton className="h-5 w-24" />
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {Array.from({ length: 5 }).map((_v: unknown, index: number) => (
          <div key={index} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            <Skeleton className="h-8 w-28" />
          </div>
        ))}
      </div>
    </div>
  </div>
);

const LedgerPanel = ({ bankId }: { bankId: string }) => {
  const [windowKey, setWindowKey] = useState<string>(DEFAULT_WINDOW);
  const [windowInput, setWindowInput] = useState<string>('');

  const ledgersQuery = useQuery<LedgerListResult>({
    queryKey: ['v3-ledgers', bankId],
    queryFn: () => listLedgers(bankId),
    enabled: bankId !== '',
    retry: false,
  });

  const ledgerQuery = useQuery<LedgerView>({
    queryKey: ['v3-ledger', bankId, windowKey],
    queryFn: () => getLedger(bankId, windowKey),
    enabled: bankId !== '',
    retry: false,
  });

  const historyQuery = useQuery<LedgerHistoryResult>({
    queryKey: ['v3-ledger-history', bankId, windowKey],
    queryFn: () => listLedgerHistory(bankId, windowKey, HISTORY_LIMIT),
    enabled: bankId !== '',
    retry: false,
  });

  const windowOptions: string[] = useMemo(() => {
    const listed: string[] = (ledgersQuery.data?.items ?? []).map(
      (item: LedgerListItem) => item.windowKey,
    );
    const merged: string[] = Array.from(new Set<string>([...listed, windowKey]));
    if (!merged.includes(DEFAULT_WINDOW)) merged.unshift(DEFAULT_WINDOW);
    return merged;
  }, [ledgersQuery.data, windowKey]);

  const ledger: LedgerView | undefined = ledgerQuery.data;
  const items: LedgerRevisionItem[] = historyQuery.data?.items ?? [];
  const total: number = historyQuery.data?.total ?? items.length;
  const content: string = ledger?.content ?? '';
  const revision: number = ledger?.revision ?? 0;
  const maxChars: number = ledger?.maxChars ?? historyQuery.data?.maxChars ?? 0;
  const usedChars: number = ledger?.usedChars ?? content.length;
  const pct: number = maxChars > 0 ? Math.min(100, Math.round((usedChars / maxChars) * 100)) : 0;
  const loading: boolean = ledgerQuery.isLoading || historyQuery.isLoading;
  const failed: boolean = ledgerQuery.isError || historyQuery.isError;
  const fetching: boolean = ledgerQuery.isFetching || historyQuery.isFetching;
  const errorText: string = getErrorMessage(
    ledgerQuery.error ?? historyQuery.error,
    '加载小账本失败',
  );
  const canSwitch: boolean = windowInput.trim() !== '' && windowInput.trim() !== windowKey;

  const handleRefetch = (): void => {
    void ledgerQuery.refetch();
    void historyQuery.refetch();
  };

  const switchWindow = (nextKey: string): void => {
    const next: string = nextKey.trim();
    if (next === '' || next === windowKey) return;
    setWindowKey(next);
    setWindowInput('');
  };

  return (
    <section className="flex flex-col gap-4" aria-label="窗口小账本">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-medium">窗口小账本</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            按窗口记录当前进度、结论与避坑点，写入带版本校验，可回滚到任意版本。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={windowKey} onValueChange={(value: string): void => switchWindow(value)}>
            <SelectTrigger className="w-[200px]" aria-label="选择已有窗口">
              <SelectValue placeholder="选择窗口" />
            </SelectTrigger>
            <SelectContent>
              {windowOptions.map((key: string) => (
                <SelectItem key={key} value={key}>
                  {key === DEFAULT_WINDOW ? 'default（默认窗口）' : key}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={windowInput}
            onChange={handleChange(setWindowInput)}
            maxLength={100}
            placeholder="自定义 windowKey"
            aria-label="自定义窗口标识"
            className="w-[180px]"
          />
          <Button
            size="sm"
            variant="outline"
            disabled={!canSwitch}
            onClick={() => switchWindow(windowInput)}
          >
            切换或新建窗口
          </Button>
        </div>
      </div>

      {loading ? (
        <LedgerPanelSkeleton />
      ) : failed ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center">
          <p className="text-sm text-destructive">{errorText}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={handleRefetch}
            disabled={fetching}
          >
            <RefreshCw className={fetching ? 'animate-spin' : undefined} aria-hidden />
            重新加载
          </Button>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-ai-section-type="card-stat">
            <SummaryTile
              label="当前窗口"
              value={windowKey}
              hint="windowKey，缺省窗口为 default"
              valueClassName="mt-1 font-mono text-xl font-semibold break-all text-foreground"
            />
            <SummaryTile
              label="当前版本"
              value={revision === 0 ? '尚未写入' : `r${revision}`}
              hint={`共 ${total} 条修订记录`}
            />
            <SummaryTile label="字符预算" value={`${usedChars} / ${maxChars}`} hint={`已使用 ${pct}%`}>
              <div
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="字符预算使用占比"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
              </div>
            </SummaryTile>
            <SummaryTile
              label="更新时间"
              value={formatDateTime(ledger?.updatedAt ?? null)}
              hint="最近一次写入或回滚"
              valueClassName="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground"
            />
          </div>

          {content === '' ? (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center">
              <p className="text-sm text-muted-foreground">
                窗口「{windowKey}」还没有内容。可在下方用覆盖小节、追加或替换片段写入本窗口的进度、结论或避坑点。
              </p>
            </div>
          ) : (
            <Card className="rounded-2xl">
              <CardContent className="p-4 sm:p-5">
                <Markdown className="text-sm">{content}</Markdown>
              </CardContent>
            </Card>
          )}

          <LedgerWriteForm bankId={bankId} windowKey={windowKey} revision={revision} />

          <LedgerHistoryList
            bankId={bankId}
            windowKey={windowKey}
            revision={revision}
            items={items}
            total={total}
          />
        </>
      )}
    </section>
  );
};

export default LedgerPanel;

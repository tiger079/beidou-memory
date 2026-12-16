import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenText, Layers, Play, RotateCcw } from 'lucide-react';
import type {
  BeliefEventItem,
  ConsolidateReq,
  ConsolidationRun,
  ConsolidationRunResult,
  InvalidatedMemoryUnit,
  PageResult,
  RestoreInvalidatedResult,
} from '@shared/api.interface';
import { BELIEF_EVENT_LABELS } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  consolidateBank,
  listBeliefEvents,
  listConsolidationRuns,
  listInvalidated,
  restoreInvalidated,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTimeFull } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Checkbox } from '@client/src/components/ui/checkbox';
import { Label } from '@client/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@client/src/components/ui/table';

const PAGE_SIZE = 8;

const LIMIT_OPTIONS: string[] = ['20', '40', '60', '100'];

const REASON_LABELS: Record<string, string> = {
  duplicate: '重复',
  stale: '过时',
  reflect_revision: '反思修订',
};

const reasonLabel = (reason: string): string => REASON_LABELS[reason] ?? reason;

const shortId = (id: string | null): string =>
  id === null ? '' : id.replace(/-/g, '').slice(0, 8);

interface PagerProps {
  page: number;
  pageSize: number;
  total: number;
  disabled?: boolean;
  onPageChange: (page: number) => void;
}

const Pager = ({ page, pageSize, total, disabled = false, onPageChange }: PagerProps) => {
  const totalPages: number = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
      <span className="font-mono">
        共 {total} 条，第 {page} / {totalPages} 页
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          上一页
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          下一页
        </Button>
      </div>
    </div>
  );
};

const ListSkeleton = () => (
  <div className="flex flex-col gap-2 p-4">
    {Array.from({ length: 4 }).map((_unused: unknown, index: number) => (
      <Skeleton key={index} className="h-10 w-full rounded-xl" />
    ))}
  </div>
);

const InlineError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
    <span className="min-w-0 flex-1 break-words">{message}</span>
    <Button variant="outline" size="sm" onClick={onRetry}>
      重试
    </Button>
  </div>
);

const BankConsolidationPage = () => {
  const { selectedBank, selectedBankId } = useBanks();
  const queryClient = useQueryClient();

  const [limit, setLimit] = useState<string>('40');
  const [incremental, setIncremental] = useState<boolean>(false);
  const [lastResult, setLastResult] = useState<ConsolidationRunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [runsPage, setRunsPage] = useState<number>(1);
  const [invalidatedPage, setInvalidatedPage] = useState<number>(1);
  const [beliefPage, setBeliefPage] = useState<number>(1);

  const bankReady: boolean = selectedBankId.length > 0;

  useEffect(() => {
    setRunsPage(1);
    setInvalidatedPage(1);
    setBeliefPage(1);
    setLastResult(null);
    setRunError(null);
    setRestoreError(null);
    setNotice(null);
  }, [selectedBankId]);

  const runsQuery = useQuery<PageResult<ConsolidationRun>>({
    queryKey: ['v3', 'consolidation-runs', selectedBankId, runsPage],
    enabled: bankReady,
    retry: false,
    queryFn: (): Promise<PageResult<ConsolidationRun>> =>
      listConsolidationRuns({ bankId: selectedBankId, page: runsPage, pageSize: PAGE_SIZE }),
  });

  const latestQuery = useQuery<PageResult<ConsolidationRun>>({
    queryKey: ['v3', 'consolidation-latest', selectedBankId],
    enabled: bankReady,
    retry: false,
    queryFn: (): Promise<PageResult<ConsolidationRun>> =>
      listConsolidationRuns({ bankId: selectedBankId, page: 1, pageSize: 1 }),
  });

  const invalidatedQuery = useQuery<PageResult<InvalidatedMemoryUnit>>({
    queryKey: ['v3', 'invalidated', selectedBankId, invalidatedPage],
    enabled: bankReady,
    retry: false,
    queryFn: (): Promise<PageResult<InvalidatedMemoryUnit>> =>
      listInvalidated({ bankId: selectedBankId, page: invalidatedPage, pageSize: PAGE_SIZE }),
  });

  const beliefQuery = useQuery<PageResult<BeliefEventItem>>({
    queryKey: ['v3', 'belief-events', selectedBankId, beliefPage],
    enabled: bankReady,
    retry: false,
    queryFn: (): Promise<PageResult<BeliefEventItem>> =>
      listBeliefEvents({ bankId: selectedBankId, page: beliefPage, pageSize: PAGE_SIZE }),
  });

  const runs: ConsolidationRun[] = runsQuery.data?.items ?? [];
  const runsTotal: number = runsQuery.data?.total ?? 0;
  const invalidated: InvalidatedMemoryUnit[] = invalidatedQuery.data?.items ?? [];
  const invalidatedTotal: number = invalidatedQuery.data?.total ?? 0;
  const beliefEvents: BeliefEventItem[] = beliefQuery.data?.items ?? [];
  const beliefTotal: number = beliefQuery.data?.total ?? 0;

  const latestRun: ConsolidationRun | null = latestQuery.data?.items[0] ?? null;

  const runMutation = useMutation<ConsolidationRunResult, unknown, ConsolidateReq>({
    mutationFn: (payload: ConsolidateReq): Promise<ConsolidationRunResult> =>
      consolidateBank(payload),
    retry: false,
    onSuccess: (result: ConsolidationRunResult) => {
      setRunError(null);
      setLastResult(result);
      setNotice(
        `巩固完成：候选 ${result.candidates} 条，合并 ${result.merged} 条，撤回 ${result.invalidated} 条。`,
      );
      void queryClient.invalidateQueries({
        queryKey: ['v3', 'consolidation-runs', selectedBankId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['v3', 'consolidation-latest', selectedBankId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['v3', 'invalidated', selectedBankId],
      });
      setRunsPage(1);
    },
    onError: (err: unknown) => {
      logger.error('v3 巩固分诊执行失败', err);
      setNotice(null);
      setRunError(getErrorMessage(err, '巩固执行失败，请稍后重试。'));
    },
  });

  const restoreMutation = useMutation<RestoreInvalidatedResult, unknown, string>({
    mutationFn: (id: string): Promise<RestoreInvalidatedResult> => restoreInvalidated(id),
    retry: false,
    onSuccess: (result: RestoreInvalidatedResult) => {
      setRestoreError(null);
      setNotice(
        result.droppedLinks > 0
          ? `已还原存档，重建 ${result.rebuiltLinks} 条链接，丢弃 ${result.droppedLinks} 条端点缺失的链接。`
          : `已还原存档，重建 ${result.rebuiltLinks} 条链接。`,
      );
      void queryClient.invalidateQueries({ queryKey: ['v3', 'invalidated', selectedBankId] });
      void queryClient.invalidateQueries({
        queryKey: ['v3', 'consolidation-runs', selectedBankId],
      });
    },
    onError: (err: unknown) => {
      logger.error('v3 还原撤回存档失败', err);
      setNotice(null);
      setRestoreError(getErrorMessage(err, '还原失败，请稍后重试。'));
    },
  });

  const running: boolean = runMutation.isPending;
  const restoringId: string | null = restoreMutation.isPending
    ? (restoreMutation.variables ?? null)
    : null;

  const handleRun = (): void => {
    if (!bankReady || running) return;
    setNotice(null);
    runMutation.mutate({
      bankId: selectedBankId,
      limit: Number(limit),
      incremental,
    });
  };

  const handleRestore = (unit: InvalidatedMemoryUnit): void => {
    if (!unit.restorable || restoringId !== null) return;
    setNotice(null);
    restoreMutation.mutate(unit.id);
  };

  const runsError: string | null = runsQuery.isError
    ? getErrorMessage(runsQuery.error, '巩固运行记录加载失败。')
    : null;
  const invalidatedError: string | null = invalidatedQuery.isError
    ? getErrorMessage(invalidatedQuery.error, '撤回存档加载失败。')
    : null;
  const beliefError: string | null = beliefQuery.isError
    ? getErrorMessage(beliefQuery.error, '信念账本加载失败。')
    : null;

  return (
    <PageShell
      title="巩固分诊"
      description={`${selectedBank?.name ?? '当前库'}内的近似重复与过时陈述，以及撤回存档与信念账本。`}
      icon={Layers}
    >
      {!bankReady ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          还没有选中的记忆库：先在顶部选择或注册一个库。
        </div>
      ) : (
        <>
          <section className="bd-card rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-medium text-foreground">最近一次运行</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  候选、合并与撤回三项计数取自真实运行记录。
                </p>
              </div>
              {latestRun && (
                <span className="font-mono text-xs text-muted-foreground">
                  {formatDateTimeFull(latestRun.createdAt)}
                </span>
              )}
            </div>
            {latestQuery.isPending ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {Array.from({ length: 3 }).map((_unused: unknown, index: number) => (
                  <Skeleton key={index} className="h-16 w-full rounded-xl" />
                ))}
              </div>
            ) : latestRun === null ? (
              <p className="mt-3 rounded-xl border border-dashed border-border bg-background/40 px-4 py-6 text-center text-xs text-muted-foreground">
                {latestQuery.isError
                  ? getErrorMessage(latestQuery.error, '最近一次运行加载失败。')
                  : '还没有运行记录：在下方手动运行一次巩固即可。'}
              </p>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {[
                  { label: '候选', value: latestRun.candidates, hint: '本次分诊候选条数' },
                  { label: '合并', value: latestRun.merged, hint: '重复陈述合并数' },
                  { label: '撤回', value: latestRun.invalidated, hint: '过时陈述撤回数' },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-border bg-background/40 p-3"
                  >
                    <div className="text-xs text-muted-foreground">{item.label}</div>
                    <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                      {item.value}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{item.hint}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {notice !== null && (
            <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
              {notice}
            </p>
          )}
          {restoreError !== null && (
            <p role="alert" className="text-sm text-destructive">
              {restoreError}
            </p>
          )}

          <Card className="rounded-2xl">
            <CardHeader>
              <CardTitle className="text-base font-medium">手动运行巩固</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                长耗时任务，前端已显式放宽请求超时；成功后自动刷新运行记录与撤回存档。
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="v3-consolidate-limit">候选上限</Label>
                  <Select value={limit} onValueChange={setLimit} disabled={running}>
                    <SelectTrigger id="v3-consolidate-limit" className="w-36">
                      <SelectValue placeholder="选择上限" />
                    </SelectTrigger>
                    <SelectContent>
                      {LIMIT_OPTIONS.map((option: string) => (
                        <SelectItem key={option} value={option}>
                          {option} 条
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2 pb-2">
                  <Checkbox
                    id="v3-consolidate-incremental"
                    checked={incremental}
                    disabled={running}
                    onCheckedChange={(value: boolean | 'indeterminate') =>
                      setIncremental(value === true)
                    }
                  />
                  <Label htmlFor="v3-consolidate-incremental" className="font-normal">
                    仅处理上次运行后新增记忆
                  </Label>
                </div>
                <Button
                  onClick={handleRun}
                  disabled={!bankReady || running}
                  aria-label="开始运行巩固"
                >
                  <Play aria-hidden />
                  {running ? '运行中…' : '运行巩固'}
                </Button>
              </div>
              {runError !== null && (
                <p role="alert" className="text-sm text-destructive">
                  {runError}
                </p>
              )}
              {lastResult !== null && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <span className="text-muted-foreground">本次结果</span>
                  <span>
                    候选 <span className="font-mono">{lastResult.candidates}</span>
                  </span>
                  <span>
                    合并 <span className="font-mono text-warning">{lastResult.merged}</span>
                  </span>
                  <span>
                    撤回 <span className="font-mono">{lastResult.invalidated}</span>
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="overflow-hidden rounded-2xl p-0">
            <CardHeader className="border-b border-border px-4 py-3">
              <CardTitle className="text-base font-medium">运行记录</CardTitle>
            </CardHeader>
            {runsError !== null ? (
              <div className="p-4">
                <InlineError message={runsError} onRetry={() => void runsQuery.refetch()} />
              </div>
            ) : runsQuery.isPending ? (
              <ListSkeleton />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[180px]">时间</TableHead>
                        <TableHead className="text-right">候选</TableHead>
                        <TableHead className="text-right">合并</TableHead>
                        <TableHead className="text-right">撤回</TableHead>
                        <TableHead>状态或错误</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {runs.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                            还没有运行记录。
                          </TableCell>
                        </TableRow>
                      ) : (
                        runs.map((run: ConsolidationRun) => (
                          <TableRow key={run.id}>
                            <TableCell className="font-mono text-xs">
                              {formatDateTimeFull(run.createdAt)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              {run.candidates}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs text-warning">
                              {run.merged}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              {run.invalidated}
                            </TableCell>
                            <TableCell className="max-w-[360px]">
                              <span
                                className="block truncate text-xs text-muted-foreground"
                                title={run.detail ?? '完成'}
                              >
                                {run.detail ?? '完成'}
                              </span>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
                <Pager
                  page={runsPage}
                  pageSize={PAGE_SIZE}
                  total={runsTotal}
                  disabled={runsQuery.isFetching}
                  onPageChange={setRunsPage}
                />
              </>
            )}
          </Card>

          <Card className="overflow-hidden rounded-2xl p-0">
            <CardHeader className="border-b border-border px-4 py-3">
              <CardTitle className="text-base font-medium">撤回存档</CardTitle>
            </CardHeader>
            {invalidatedError !== null ? (
              <div className="p-4">
                <InlineError
                  message={invalidatedError}
                  onRetry={() => void invalidatedQuery.refetch()}
                />
              </div>
            ) : invalidatedQuery.isPending ? (
              <ListSkeleton />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>内容摘要</TableHead>
                        <TableHead className="w-[120px]">撤回原因</TableHead>
                        <TableHead className="w-[150px]">时间</TableHead>
                        <TableHead className="w-[130px]">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invalidated.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                            暂时没有撤回存档。
                          </TableCell>
                        </TableRow>
                      ) : (
                        invalidated.map((unit: InvalidatedMemoryUnit) => (
                          <TableRow key={unit.id}>
                            <TableCell className="max-w-[420px]">
                              <span className="block truncate" title={unit.content}>
                                {unit.content}
                              </span>
                              <span className="mt-0.5 block font-mono text-xs text-muted-foreground">
                                {unit.sourceTable} · {shortId(unit.sourceId)}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">{reasonLabel(unit.reason)}</Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-muted-foreground">
                              {formatDateTimeFull(unit.createdAt)}
                            </TableCell>
                            <TableCell>
                              {unit.restoredAt !== null ? (
                                <Badge variant="secondary">已还原</Badge>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={!unit.restorable || restoringId !== null}
                                  onClick={() => handleRestore(unit)}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                                  {restoringId === unit.id ? '还原中…' : '还原'}
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
                <Pager
                  page={invalidatedPage}
                  pageSize={PAGE_SIZE}
                  total={invalidatedTotal}
                  disabled={invalidatedQuery.isFetching || restoringId !== null}
                  onPageChange={setInvalidatedPage}
                />
              </>
            )}
          </Card>

          <Card className="overflow-hidden rounded-2xl p-0">
            <CardHeader className="border-b border-border px-4 py-3">
              <CardTitle className="flex items-center gap-2 text-base font-medium">
                <BookOpenText className="h-4 w-4 text-muted-foreground" aria-hidden />
                信念账本
              </CardTitle>
            </CardHeader>
            {beliefError !== null ? (
              <div className="p-4">
                <InlineError message={beliefError} onRetry={() => void beliefQuery.refetch()} />
              </div>
            ) : beliefQuery.isPending ? (
              <ListSkeleton />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[110px]">事件类型</TableHead>
                        <TableHead className="w-[170px]">时间</TableHead>
                        <TableHead>前后摘要</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {beliefEvents.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={3} className="py-8 text-center text-sm text-muted-foreground">
                            还没有信念事件。
                          </TableCell>
                        </TableRow>
                      ) : (
                        beliefEvents.map((event: BeliefEventItem) => {
                          const oldId: string = shortId(event.oldId);
                          const newId: string = shortId(event.newId);
                          return (
                            <TableRow key={event.id}>
                              <TableCell>
                                <Badge variant={event.eventType === 'supersede' ? 'default' : 'destructive'}>
                                  {BELIEF_EVENT_LABELS[event.eventType]}
                                </Badge>
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {formatDateTimeFull(event.createdAt)}
                              </TableCell>
                              <TableCell className="max-w-[520px]">
                                <span className="block truncate" title={event.subject}>
                                  {event.subject}
                                </span>
                                <span className="mt-0.5 block font-mono text-xs text-muted-foreground">
                                  {oldId.length > 0 ? oldId : '—'}
                                  {' → '}
                                  {newId.length > 0 ? newId : '—'}
                                </span>
                                {event.detail !== null && event.detail.length > 0 && (
                                  <span
                                    className="mt-0.5 block truncate text-xs text-muted-foreground"
                                    title={event.detail}
                                  >
                                    {event.detail}
                                  </span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
                <Pager
                  page={beliefPage}
                  pageSize={PAGE_SIZE}
                  total={beliefTotal}
                  disabled={beliefQuery.isFetching}
                  onPageChange={setBeliefPage}
                />
              </>
            )}
          </Card>
        </>
      )}
    </PageShell>
  );
};

export default BankConsolidationPage;

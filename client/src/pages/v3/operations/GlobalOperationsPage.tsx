import { useMemo, useState } from 'react';
import { ListChecks, RefreshCw, Search } from 'lucide-react';
import type { OperationKind, OperationStatus, OperationTask } from '@shared/api.interface';
import {
  OPERATION_KINDS,
  OPERATION_KIND_LABELS,
  OPERATION_STATUSES,
  OPERATION_STATUS_LABELS,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { formatDateTime } from '@client/src/utils/format';
import OperationActions from './OperationActions';
import { OperationProgress, OperationStatusBadge } from './OperationBadges';
import { cancelHint, retryHint, taskDurationLabel, taskProgress } from './operation-helpers';
import { useOperationsTasks } from './use-operations-tasks';

const compact = (value: number): string =>
  new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

const SummaryCard = ({ label, value, hint }: { label: string; value: number; hint: string }) => (
  <div className="bd-card rounded-2xl border border-border bg-card p-4">
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
      {compact(value)}
    </div>
    <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{hint}</div>
  </div>
);

const TableSkeleton = () => (
  <>
    {Array.from({ length: 8 }).map((_item: unknown, row: number) => (
      <tr key={row} className="border-b border-border/60 last:border-0">
        {Array.from({ length: 7 }).map((_cell: unknown, col: number) => (
          <td key={col} className="py-2.5 pr-3">
            <Skeleton className="h-4 w-full" />
          </td>
        ))}
      </tr>
    ))}
  </>
);

const GlobalOperationsPage = () => {
  const [kind, setKind] = useState<'all' | OperationKind>('all');
  const [status, setStatus] = useState<'all' | OperationStatus>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<OperationTask | null>(null);

  const { tasks, total, loading, error, pageSize, refetch } = useOperationsTasks({
    kind: kind === 'all' ? undefined : kind,
    status: status === 'all' ? undefined : status,
  });

  const rows = useMemo<OperationTask[]>(() => {
    const needle: string = query.trim().toLowerCase();
    if (needle === '') return tasks;
    return tasks.filter((task: OperationTask) =>
      `${task.title} ${task.bankName} ${task.id}`.toLowerCase().includes(needle),
    );
  }, [tasks, query]);

  const counts = useMemo(() => {
    const result: Record<OperationStatus, number> = {
      running: 0,
      queued: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    tasks.forEach((task: OperationTask) => {
      result[task.status] += 1;
    });
    return result;
  }, [tasks]);

  const hasFilter: boolean = kind !== 'all' || status !== 'all' || query.trim() !== '';

  const resetFilters = (): void => {
    setKind('all');
    setStatus('all');
    setQuery('');
  };

  return (
    <PageShell
      title="任务中心"
      description="所有智能体的写入提取、巩固分诊、建边与文档导入任务，统一成一张表。"
      icon={ListChecks}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-border text-muted-foreground">
            取消 / 重试已接后端
          </Badge>
          <Button variant="outline" size="sm" onClick={refetch} disabled={loading}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            刷新
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-ai-section-type="card-stat">
        <SummaryCard label="运行中" value={counts.running} hint="当前筛选结果中的运行任务" />
        <SummaryCard label="排队中" value={counts.queued} hint="等待后台排空的受理与导入" />
        <SummaryCard label="失败" value={counts.failed} hint="可尝试重试的失败任务" />
        <SummaryCard
          label="已完成"
          value={counts.completed}
          hint={`另有 ${counts.cancelled} 条已取消`}
        />
      </div>

      {error !== '' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="min-w-0 break-words text-destructive">{error}</span>
          <Button variant="outline" size="sm" onClick={refetch}>
            重试
          </Button>
        </div>
      )}

      <section className="bd-card overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="在当前结果里搜索任务标题、记忆库或 ID"
              aria-label="搜索任务"
              className="pl-9"
            />
          </div>
          <Select
            value={kind}
            onValueChange={(value: string) => setKind(value as 'all' | OperationKind)}
          >
            <SelectTrigger className="w-[150px]" aria-label="类型筛选">
              <SelectValue placeholder="类型" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部类型</SelectItem>
              {OPERATION_KINDS.map((item: OperationKind) => (
                <SelectItem key={item} value={item}>
                  {OPERATION_KIND_LABELS[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={status}
            onValueChange={(value: string) => setStatus(value as 'all' | OperationStatus)}
          >
            <SelectTrigger className="w-[150px]" aria-label="状态筛选">
              <SelectValue placeholder="状态" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              {OPERATION_STATUSES.map((item: OperationStatus) => (
                <SelectItem key={item} value={item}>
                  {OPERATION_STATUS_LABELS[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasFilter && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              清空筛选
            </Button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                <th scope="col" className="py-2.5 pl-4 pr-3 font-medium">
                  任务
                </th>
                <th scope="col" className="w-[110px] py-2.5 pr-3 font-medium">
                  类型
                </th>
                <th scope="col" className="w-[170px] py-2.5 pr-3 font-medium">
                  记忆库
                </th>
                <th scope="col" className="w-[100px] py-2.5 pr-3 font-medium">
                  状态
                </th>
                <th scope="col" className="w-[150px] py-2.5 pr-3 font-medium">
                  进度
                </th>
                <th scope="col" className="w-[90px] py-2.5 pr-3 font-medium">
                  耗时
                </th>
                <th scope="col" className="w-[96px] py-2.5 pr-4 font-medium">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeleton />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-muted-foreground">
                    {hasFilter
                      ? '当前筛选下没有任务，清空筛选后再看完整队列。'
                      : '还没有任务记录：写入、巩固、建边或导入后，这里会出现。'}
                  </td>
                </tr>
              ) : (
                rows.map((task: OperationTask) => (
                  <tr
                    key={`${task.kind}-${task.id}`}
                    className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-accent/40"
                    onClick={() => setSelected(task)}
                  >
                    <td className="min-w-[240px] py-2.5 pl-4 pr-3">
                      <button
                        type="button"
                        className="block max-w-[320px] truncate text-left font-medium text-foreground hover:text-primary"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelected(task);
                        }}
                      >
                        {task.title}
                      </button>
                      <span className="mt-0.5 block font-mono text-xs text-muted-foreground">
                        {task.id.slice(0, 8)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant="outline">{OPERATION_KIND_LABELS[task.kind]}</Badge>
                    </td>
                    <td className="max-w-[170px] truncate py-2.5 pr-3 text-xs text-muted-foreground">
                      {task.bankName || '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <OperationStatusBadge status={task.status} />
                    </td>
                    <td className="py-2.5 pr-3">
                      <OperationProgress value={taskProgress(task)} />
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                      {taskDurationLabel(task)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <OperationActions task={task} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            共 {total.toLocaleString('zh-CN')} 条 · 已加载 {tasks.length} 条 · pageSize {pageSize}
            {rows.length !== tasks.length ? ` · 搜索命中 ${rows.length} 条` : ''}
          </span>
          <Button variant="outline" size="sm" onClick={refetch} disabled={loading}>
            刷新
          </Button>
        </div>
      </section>

      <Dialog open={selected !== null} onOpenChange={(open: boolean) => !open && setSelected(null)}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-lg">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="break-words">{selected.title}</DialogTitle>
                <DialogDescription>
                  {OPERATION_KIND_LABELS[selected.kind]} · {selected.bankName || '未知记忆库'}
                </DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                  <dt className="text-xs text-muted-foreground">状态</dt>
                  <dd className="mt-1">
                    <OperationStatusBadge status={selected.status} />
                  </dd>
                </div>
                <div className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                  <dt className="text-xs text-muted-foreground">进度</dt>
                  <dd className="mt-1">
                    <OperationProgress value={taskProgress(selected)} />
                  </dd>
                </div>
                <div className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                  <dt className="text-xs text-muted-foreground">条数</dt>
                  <dd className="mt-1 font-mono text-sm">
                    {selected.itemsDone}
                    {selected.itemsTotal > 0 ? ` / ${selected.itemsTotal}` : ''}
                  </dd>
                </div>
                <div className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                  <dt className="text-xs text-muted-foreground">开始</dt>
                  <dd className="mt-1 font-mono text-xs">
                    {formatDateTime(selected.startedAt)}
                  </dd>
                </div>
              </dl>
              <div className="rounded-lg border border-border/70 bg-background/40 p-3">
                <div className="text-xs text-muted-foreground">明细</div>
                <p className="mt-1 break-words text-sm text-foreground">
                  {selected.detail || '—'}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-background/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">任务动作</span>
                  <OperationActions task={selected} variant="button" />
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  取消：{cancelHint(selected)}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  重试：{retryHint(selected)}
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};

export default GlobalOperationsPage;

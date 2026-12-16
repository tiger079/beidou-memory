import { useMemo, useState } from 'react';
import type { ComponentProps, KeyboardEvent, MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { FileText, RefreshCw, Search } from 'lucide-react';
import type { OperationKind, OperationStatus, OperationTask } from '@shared/api.interface';
import {
  OPERATION_KINDS,
  OPERATION_KIND_LABELS,
  OPERATION_STATUSES,
  OPERATION_STATUS_LABELS,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { bankHref } from '@client/src/components/memory/bank-views';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Table, TableColumnsType } from '@client/src/platform/table';
import OperationActions from './operations/OperationActions';
import { OperationStatusBadge, OperationProgress } from './operations/OperationBadges';
import { taskDurationLabel, taskProgress } from './operations/operation-helpers';
import TaskDetailSheet from './operations/TaskDetailSheet';
import { useOperationsTasks } from './operations/use-operations-tasks';

interface ClickableTaskRowProps extends ComponentProps<'tr'> {
  'data-row-key'?: string;
  task: OperationTask | undefined;
  onOpen: (task: OperationTask) => void;
}

const ClickableTaskRow = ({ task, children, onOpen, ...rest }: ClickableTaskRowProps) => {
  const activate = (): void => {
    if (task) onOpen(task);
  };
  const handleClick = (event: MouseEvent<HTMLTableRowElement>): void => {
    const target: HTMLElement = event.target as HTMLElement;
    if (target.closest('a, button')) return;
    activate();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLTableRowElement>): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    activate();
  };

  return (
    <tr
      {...rest}
      tabIndex={task ? 0 : undefined}
      aria-label={task ? `查看任务详情 ${task.title}` : undefined}
      className={`${rest.className ?? ''} cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60`}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {children}
    </tr>
  );
};

const SummaryCard = ({
  label,
  value,
  hint,
  loading,
}: {
  label: string;
  value: number;
  hint: string;
  loading: boolean;
}) => (
  <div className="bd-card rounded-2xl border border-border bg-card p-4">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    {loading ? (
      <Skeleton className="mt-2 h-8 w-16" />
    ) : (
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
        {value.toLocaleString('zh-CN')}
      </p>
    )}
    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{hint}</p>
  </div>
);

const TableSkeleton = () => (
  <div className="flex flex-col gap-2" aria-busy="true">
    <div className="flex gap-3 border-b border-border px-4 py-3">
      {[1, 2, 3, 4, 5, 6].map((item: number) => (
        <Skeleton key={item} className="h-4 flex-1" />
      ))}
    </div>
    {Array.from({ length: 8 }).map((_item: unknown, index: number) => (
      <div key={index} className="flex gap-3 border-b border-border/60 px-4 py-3 last:border-0">
        <Skeleton className="h-4 flex-[2]" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-12" />
      </div>
    ))}
  </div>
);

const BankTasksPage = () => {
  const { selectedBank, selectedBankId, loading: banksLoading } = useBanks();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | OperationKind>('all');
  const [status, setStatus] = useState<'all' | OperationStatus>('all');
  const [selected, setSelected] = useState<OperationTask | null>(null);

  const { tasks, total, loading, error, pageSize, refetch } = useOperationsTasks({
    bankId: selectedBankId,
    kind: kind === 'all' ? undefined : kind,
    status: status === 'all' ? undefined : status,
    enabled: Boolean(selectedBankId),
  });

  const rows = useMemo<OperationTask[]>(() => {
    const needle: string = query.trim().toLowerCase();
    if (needle === '') return tasks;
    return tasks.filter((task: OperationTask) =>
      `${task.title} ${task.id} ${task.bankName}`.toLowerCase().includes(needle),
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

  const taskByKey = useMemo(() => {
    const map: Map<string, OperationTask> = new Map();
    tasks.forEach((task: OperationTask) => map.set(`${task.kind}-${task.id}`, task));
    return map;
  }, [tasks]);

  const tableComponents = useMemo(
    () => ({
      body: {
        row: (props: ClickableTaskRowProps) => {
          const key: string | undefined = props['data-row-key'];
          return (
            <ClickableTaskRow
              {...props}
              task={key === undefined ? undefined : taskByKey.get(key)}
              onOpen={setSelected}
            />
          );
        },
      },
    }),
    [taskByKey],
  );

  const hasFilter: boolean = kind !== 'all' || status !== 'all' || query.trim() !== '';

  const columns: TableColumnsType<OperationTask> = [
    {
      title: '任务',
      key: 'title',
      width: 300,
      render: (_value: unknown, task: OperationTask) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground" title={task.title}>
            {task.title}
          </p>
          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
            {task.id.slice(0, 8)}
          </p>
        </div>
      ),
    },
    {
      title: '类型',
      key: 'kind',
      width: 110,
      render: (_value: unknown, task: OperationTask) => (
        <span className="text-xs text-muted-foreground">{OPERATION_KIND_LABELS[task.kind]}</span>
      ),
    },
    {
      title: '状态',
      key: 'status',
      width: 110,
      render: (_value: unknown, task: OperationTask) => (
        <OperationStatusBadge status={task.status} />
      ),
    },
    {
      title: '进度',
      key: 'progress',
      width: 170,
      render: (_value: unknown, task: OperationTask) => (
        <OperationProgress value={taskProgress(task)} />
      ),
    },
    {
      title: '耗时',
      key: 'duration',
      width: 96,
      render: (_value: unknown, task: OperationTask) => (
        <span className="font-mono text-xs text-muted-foreground">{taskDurationLabel(task)}</span>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      fixed: 'right',
      render: (_value: unknown, task: OperationTask) => (
        <div className="flex items-center gap-1">
          <OperationActions task={task} />
          <Button
            variant="ghost"
            size="sm"
            className="px-2"
            aria-label={`查看任务详情：${task.title}`}
            onClick={(event) => {
              event.stopPropagation();
              setSelected(task);
            }}
          >
            详情
          </Button>
        </div>
      ),
    },
  ];

  if (!banksLoading && !selectedBankId) {
    return (
      <PageShell title="任务" description="当前还没有可用的记忆库：先注册智能体，再回到这里查看写入与后台任务。">
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          暂无记忆库。
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="任务"
      description={`${selectedBank?.name ?? '当前库'}的写入提取、文档导入、巩固分诊与建边，合并成一张任务表。`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={bankHref(selectedBankId, 'documents')}>
              <FileText className="h-4 w-4" aria-hidden />
              导入文档
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={refetch} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} aria-hidden />
            刷新
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-ai-section-type="card-stat">
        <SummaryCard
          label="运行中"
          value={counts.running}
          hint="提取中与建边中的任务"
          loading={loading && tasks.length === 0}
        />
        <SummaryCard
          label="排队中"
          value={counts.queued}
          hint="受理中与待导入的任务"
          loading={loading && tasks.length === 0}
        />
        <SummaryCard
          label="失败"
          value={counts.failed}
          hint="可在行内直接重试"
          loading={loading && tasks.length === 0}
        />
        <SummaryCard
          label="已完成"
          value={counts.completed}
          hint={`另有 ${counts.cancelled} 条已取消`}
          loading={loading && tasks.length === 0}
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
              placeholder="在当前结果里搜索任务或 ID"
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
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setKind('all');
                setStatus('all');
                setQuery('');
              }}
            >
              清空筛选
            </Button>
          )}
        </div>

        {loading && tasks.length === 0 ? (
          <TableSkeleton />
        ) : (
          <Table<OperationTask>
            rowKey={(task: OperationTask) => `${task.kind}-${task.id}`}
            columns={columns}
            dataSource={rows}
            components={tableComponents}
            scroll={{ x: 960, y: 480 }}
            pagination={false}
            locale={{
              emptyText: hasFilter
                ? '当前筛选下没有任务，清空筛选后再看完整队列。'
                : '还没有任务记录：写入、巩固、建边或导入后，这里会出现。',
            }}
          />
        )}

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

      <TaskDetailSheet task={selected} onClose={() => setSelected(null)} />
    </PageShell>
  );
};

export default BankTasksPage;

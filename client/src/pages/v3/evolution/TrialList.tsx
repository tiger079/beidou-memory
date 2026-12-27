import { useState } from 'react';
import type { MouseEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Loader2, RefreshCw, RotateCcw, Scale } from 'lucide-react';
import { toast } from 'sonner';
import type {
  EvolutionTrialListResult,
  EvolutionTrialStatus,
  EvolutionTrialView,
} from '@shared/api.interface';
import {
  EVOLUTION_ACTION_LABELS,
  EVOLUTION_TRIAL_STATUSES,
  EVOLUTION_TRIAL_STATUS_LABELS,
  isEvolutionTrialStatus,
} from '@shared/api.interface';
import {
  evaluateEvolutionTrial,
  listEvolutionTrials,
  rollbackEvolutionTrial,
} from '@client/src/api/memory/evolution';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';
import TrialDetailDialog from './TrialDetailDialog';
import {
  TrialStatusBadge,
  clipText,
  invalidateEvolutionQueries,
  summarizeMeasuredDelta,
  trialTargetLabel,
} from './evolution-shared';

const PAGE_SIZE = 10;
const SKELETON_ROWS = 5;

type StatusFilter = 'all' | EvolutionTrialStatus;

const STATUS_FILTERS: StatusFilter[] = ['all', ...EVOLUTION_TRIAL_STATUSES];

const TRIAL_COLUMNS: string[] = [
  '目标卡',
  '动作',
  '状态',
  '实测差异',
  '裁决原因',
  '时间',
  '操作',
];

const isStatusFilter = (value: string): value is StatusFilter =>
  value === 'all' || isEvolutionTrialStatus(value);

interface TrialListProps {
  bankId: string;
}

const TrialList = ({ bankId }: TrialListProps) => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState<number>(1);
  const [detailId, setDetailId] = useState<string>('');
  const [detailOpen, setDetailOpen] = useState<boolean>(false);
  const [evaluateTarget, setEvaluateTarget] =
    useState<EvolutionTrialView | null>(null);
  const [rollbackTarget, setRollbackTarget] =
    useState<EvolutionTrialView | null>(null);
  const [rollbackReason, setRollbackReason] = useState<string>('');

  const listQuery = useQuery<EvolutionTrialListResult>({
    queryKey: ['v3-evolution-trials', bankId, statusFilter, page],
    enabled: bankId !== '',
    retry: false,
    queryFn: () =>
      listEvolutionTrials({
        bankId,
        status: statusFilter === 'all' ? '' : statusFilter,
        page,
        pageSize: PAGE_SIZE,
      }),
  });

  const evaluateMutation = useMutation<
    EvolutionTrialView,
    unknown,
    EvolutionTrialView
  >({
    mutationFn: (trial: EvolutionTrialView) =>
      evaluateEvolutionTrial(bankId, trial.id),
    retry: false,
    onSuccess: async (result: EvolutionTrialView): Promise<void> => {
      setEvaluateTarget(null);
      const reasons: string =
        result.decisionReasons.length > 0
          ? clipText(result.decisionReasons.slice(0, 3).join('；'), 140)
          : '无裁决说明';
      const outcome: string =
        result.status === 'accepted'
          ? '已接受，候选改动已应用'
          : result.status === 'rejected'
            ? '已拒绝，技能卡保持原样'
            : EVOLUTION_TRIAL_STATUS_LABELS[result.status];
      toast.success(`评估完成：${outcome}。${reasons}`);
      await invalidateEvolutionQueries(queryClient, bankId);
    },
    onError: (err: unknown): void => {
      toast.error(getErrorMessage(err, '评估进化试验失败'));
    },
  });

  const rollbackMutation = useMutation<
    EvolutionTrialView,
    unknown,
    { trial: EvolutionTrialView; reason: string }
  >({
    mutationFn: ({ trial, reason }) => {
      const trimmed: string = reason.trim();
      return rollbackEvolutionTrial(
        bankId,
        trial.id,
        trimmed === '' ? undefined : trimmed,
      );
    },
    retry: false,
    onSuccess: async (result: EvolutionTrialView): Promise<void> => {
      setRollbackTarget(null);
      setRollbackReason('');
      toast.success(
        `已回滚到基线快照，试验状态：${EVOLUTION_TRIAL_STATUS_LABELS[result.status]}`,
      );
      await invalidateEvolutionQueries(queryClient, bankId);
    },
    onError: (err: unknown): void => {
      toast.error(getErrorMessage(err, '回滚进化试验失败'));
    },
  });

  const items: EvolutionTrialView[] = listQuery.data?.items ?? [];
  const total: number = listQuery.data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const renderBody = () => {
    if (listQuery.isPending) {
      return Array.from({ length: SKELETON_ROWS }).map(
        (_v: unknown, rowIndex: number) => (
          <tr key={rowIndex} className="border-b border-border/60 last:border-0">
            {TRIAL_COLUMNS.map((label: string) => (
              <td key={label} className="py-2.5 pr-3">
                <Skeleton className="h-4 w-full" />
              </td>
            ))}
          </tr>
        ),
      );
    }
    if (listQuery.isError) {
      return (
        <tr className="border-0">
          <td colSpan={TRIAL_COLUMNS.length} className="py-6 text-center">
            <p className="break-words text-xs text-destructive">
              {getErrorMessage(listQuery.error, '加载进化试验列表失败')}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => void listQuery.refetch()}
            >
              重试
            </Button>
          </td>
        </tr>
      );
    }
    if (items.length === 0) {
      return (
        <tr className="border-0">
          <td
            colSpan={TRIAL_COLUMNS.length}
            className="py-8 text-center text-xs text-muted-foreground"
          >
            {statusFilter === 'all'
              ? '还没有预注册试验：点击页面右上角「新建预注册试验」，为技能卡预注册一次可证伪的演化试验。'
              : `当前筛选（${EVOLUTION_TRIAL_STATUS_LABELS[statusFilter]}）下没有试验。`}
          </td>
        </tr>
      );
    }
    return items.map((trial: EvolutionTrialView) => {
      const targetLabel: string = trialTargetLabel(trial);
      const reasonsTitle: string = trial.decisionReasons.join('；');
      const deltaText: string = summarizeMeasuredDelta(trial.measuredDelta);
      return (
        <tr
          key={trial.id}
          className="border-b border-border/60 last:border-0 hover:bg-accent/40"
        >
          <td className="min-w-[160px] py-2.5 pr-3">
            <span
              className="block max-w-[220px] truncate text-sm text-foreground"
              title={targetLabel}
            >
              {targetLabel}
            </span>
            <span
              className="mt-0.5 block max-w-[220px] truncate font-mono text-xs text-muted-foreground"
              title={trial.targetId}
            >
              {trial.targetId.slice(0, 8)}
            </span>
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-muted-foreground">
            {EVOLUTION_ACTION_LABELS[trial.action]}
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3">
            <TrialStatusBadge status={trial.status} />
          </td>
          <td className="min-w-[160px] py-2.5 pr-3">
            <span
              className="block max-w-[240px] truncate text-xs text-foreground"
              title={deltaText}
            >
              {deltaText}
            </span>
          </td>
          <td className="min-w-[160px] py-2.5 pr-3">
            {trial.decisionReasons.length === 0 ? (
              <span className="text-xs text-muted-foreground">—</span>
            ) : (
              <span
                className="block max-w-[220px] truncate text-xs text-muted-foreground"
                title={reasonsTitle}
              >
                {clipText(trial.decisionReasons[0], 32)}
                {trial.decisionReasons.length > 1
                  ? ` 等 ${trial.decisionReasons.length} 条`
                  : ''}
              </span>
            )}
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
            <span className="block">
              {trial.evaluatedAt === null
                ? '尚未评估'
                : `评估于 ${formatDateTime(trial.evaluatedAt)}`}
            </span>
            <span className="mt-0.5 block">
              创建于 {formatDateTime(trial.createdAt)}
            </span>
          </td>
          <td className="whitespace-nowrap py-2.5 pr-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {trial.status === 'registered' && (
                <Button
                  size="sm"
                  aria-label={`评估试验：${targetLabel}`}
                  onClick={() => setEvaluateTarget(trial)}
                >
                  <Scale aria-hidden />
                  评估
                </Button>
              )}
              {trial.status === 'accepted' && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`回滚试验：${targetLabel}`}
                  onClick={() => {
                    setRollbackReason('');
                    setRollbackTarget(trial);
                  }}
                >
                  <RotateCcw aria-hidden />
                  回滚
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                aria-label={`查看试验详情：${targetLabel}`}
                onClick={() => {
                  setDetailId(trial.id);
                  setDetailOpen(true);
                }}
              >
                <Eye aria-hidden />
                详情
              </Button>
            </div>
          </td>
        </tr>
      );
    });
  };

  return (
    <>
      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-medium text-foreground">进化试验</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              预注册的数据点：基线/候选快照、可证伪预测与回滚阈值；评估后才应用候选改动。
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="v3-evolution-status">状态</Label>
              <Select
                value={statusFilter}
                onValueChange={(value: string) => {
                  if (isStatusFilter(value)) {
                    setStatusFilter(value);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger
                  id="v3-evolution-status"
                  size="sm"
                  className="w-36"
                  aria-label="按试验状态筛选"
                >
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTERS.map((value: StatusFilter) => (
                    <SelectItem key={value} value={value}>
                      {value === 'all'
                        ? '全部状态'
                        : EVOLUTION_TRIAL_STATUS_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={listQuery.isFetching || bankId === ''}
              onClick={() => void listQuery.refetch()}
            >
              <RefreshCw
                className={listQuery.isFetching ? 'animate-spin' : undefined}
                aria-hidden
              />
              刷新
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                {TRIAL_COLUMNS.map((label: string) => (
                  <th key={label} scope="col" className="py-2 pr-3 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{renderBody()}</tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            第 {page} / {totalPages} 页，共 {total} 条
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
      </section>

      <TrialDetailDialog
        bankId={bankId}
        trialId={detailId}
        open={detailOpen}
        onOpenChange={(open: boolean) => setDetailOpen(open)}
      />

      {/* 评估确认 */}
      <AlertDialog
        open={evaluateTarget !== null}
        onOpenChange={(open: boolean) => {
          if (!open && !evaluateMutation.isPending) setEvaluateTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>评估这个预注册试验？</AlertDialogTitle>
            <AlertDialogDescription>
              将按该技能卡在 skill_events 里的 trial 历史做确定性回放与消融裁决；若达到预测与回滚阈值，会直接应用候选改动（
              {evaluateTarget === null
                ? ''
                : EVOLUTION_ACTION_LABELS[evaluateTarget.action]}
              ），否则保持原样并记为已拒绝。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={evaluateMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={evaluateMutation.isPending || evaluateTarget === null}
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                event.preventDefault();
                if (evaluateTarget !== null) {
                  evaluateMutation.mutate(evaluateTarget);
                }
              }}
            >
              {evaluateMutation.isPending && (
                <Loader2 className="animate-spin" aria-hidden />
              )}
              确认评估
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 回滚确认 */}
      <AlertDialog
        open={rollbackTarget !== null}
        onOpenChange={(open: boolean) => {
          if (
            !open &&
            !rollbackMutation.isPending
          ) {
            setRollbackTarget(null);
            setRollbackReason('');
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>回滚这个已接受的试验？</AlertDialogTitle>
            <AlertDialogDescription>
              会把技能卡内容还原到试验的基线快照、版本号加一并记录 restored 事件；可填写回滚原因（可选，最多 500 字）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="v3-evolution-rollback-reason">回滚原因（可选）</Label>
            <Input
              id="v3-evolution-rollback-reason"
              value={rollbackReason}
              maxLength={500}
              placeholder="例如：上线后 η 连续下跌"
              disabled={rollbackMutation.isPending}
              onChange={(event) => setRollbackReason(event.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rollbackMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rollbackMutation.isPending || rollbackTarget === null}
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                event.preventDefault();
                if (rollbackTarget !== null) {
                  rollbackMutation.mutate({
                    trial: rollbackTarget,
                    reason: rollbackReason,
                  });
                }
              }}
            >
              {rollbackMutation.isPending && (
                <Loader2 className="animate-spin" aria-hidden />
              )}
              确认回滚
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default TrialList;

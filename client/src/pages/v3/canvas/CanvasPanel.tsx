import { useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, History, Loader2, NotebookPen, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CanvasHistoryResult,
  CanvasPatchAction,
  CanvasRevisionItem,
  CanvasRollbackResult,
  CanvasView,
} from '@shared/api.interface';
import { CANVAS_ACTION_LABELS } from '@shared/api.interface';
import { getCanvas, listCanvasHistory, rollbackCanvas } from '@client/src/api/memory/canvas';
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
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Markdown } from '@client/src/components/ui/markdown';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import CanvasActionDialog from './CanvasActionDialog';

const HISTORY_LIMIT = 50;
const PREVIEW_MAX = 60;

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const hasText = (value: string | null): value is string =>
  value !== null && value.trim() !== '';

/** 与「摘要四格 + 内容块 + 历史五行」同构的骨架，避免加载完跳版 */
const CanvasPanelSkeleton = () => (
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
    <Skeleton className="h-40 w-full rounded-2xl" />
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

const CanvasPanel = ({ bankId }: { bankId: string }) => {
  const queryClient = useQueryClient();
  const [dialogAction, setDialogAction] = useState<CanvasPatchAction | null>(null);
  const [rollbackTarget, setRollbackTarget] = useState<CanvasRevisionItem | null>(null);

  const canvasQuery = useQuery<CanvasView>({
    queryKey: ['v3-canvas', bankId],
    queryFn: () => getCanvas(bankId),
    enabled: bankId !== '',
    retry: false,
  });

  const historyQuery = useQuery<CanvasHistoryResult>({
    queryKey: ['v3-canvas-history', bankId],
    queryFn: () => listCanvasHistory(bankId, HISTORY_LIMIT),
    enabled: bankId !== '',
    retry: false,
  });

  const rollbackMutation = useMutation<CanvasRollbackResult, unknown, number>({
    mutationFn: (revision: number) => rollbackCanvas({ bankId, revision }),
    retry: false,
    onSuccess: async (result: CanvasRollbackResult): Promise<void> => {
      toast.success(`已还原到 r${result.rolledBackTo}，当前版本为 r${result.revision}`);
      setRollbackTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['v3-canvas', bankId] });
      await queryClient.invalidateQueries({ queryKey: ['v3-canvas-history', bankId] });
    },
    onError: (err: unknown): void => {
      toast.error(getErrorMessage(err, '还原画布版本失败'));
    },
  });

  const canvas: CanvasView | undefined = canvasQuery.data;
  const items: CanvasRevisionItem[] = historyQuery.data?.items ?? [];
  const total: number = historyQuery.data?.total ?? items.length;
  const content: string = canvas?.content ?? '';
  const revision: number = canvas?.revision ?? 0;
  const maxChars: number = canvas?.maxChars ?? historyQuery.data?.maxChars ?? 0;
  const usedChars: number = canvas?.usedChars ?? content.length;
  const pct: number = maxChars > 0 ? Math.min(100, Math.round((usedChars / maxChars) * 100)) : 0;
  const currentItem: CanvasRevisionItem | undefined = items.find(
    (item: CanvasRevisionItem) => item.revision === revision,
  );
  const verifiedCount: number = currentItem?.refs.length ?? 0;
  const unverifiedCount: number = currentItem?.unverifiedRefs.length ?? 0;
  const loading: boolean = canvasQuery.isLoading || historyQuery.isLoading;
  const failed: boolean = canvasQuery.isError || historyQuery.isError;
  const fetching: boolean = canvasQuery.isFetching || historyQuery.isFetching;
  const errorText: string = getErrorMessage(
    canvasQuery.error ?? historyQuery.error,
    '加载常驻画布失败',
  );

  const handleRefetch = (): void => {
    void canvasQuery.refetch();
    void historyQuery.refetch();
  };

  return (
    <section className="flex flex-col gap-4" aria-label="常驻画布">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-medium">SELF 常驻画布</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Agent 主动晋升、改写、退居冷库，按硬字符预算维护，每次写入留痕并可回滚。
          </p>
        </div>
        {!loading && !failed && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setDialogAction('promote')}>
              <Plus aria-hidden />
              晋升
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDialogAction('rewrite')}>
              <NotebookPen aria-hidden />
              改写
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDialogAction('evict')}>
              <Archive aria-hidden />
              退居冷库
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <CanvasPanelSkeleton />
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
              value={formatDateTime(canvas?.updatedAt ?? null)}
              hint="最近一次写入或回滚"
              valueClassName="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground"
            />
            <SummaryTile
              label="引用校验"
              value={`${verifiedCount} / ${unverifiedCount}`}
              hint="已验证引用 / 未验证引用"
            />
          </div>

          {content === '' ? (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center">
              <p className="text-sm text-muted-foreground">
                画布还是空的。点「晋升」写入第一条常驻约定，画布上限 {maxChars} 字。
              </p>
            </div>
          ) : (
            <Card className="rounded-2xl">
              <CardContent className="p-4 sm:p-5">
                <Markdown className="text-sm">{content}</Markdown>
              </CardContent>
            </Card>
          )}

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-base font-medium">
                <History className="h-4 w-4 text-muted-foreground" aria-hidden />
                修订历史
              </h3>
              <span className="text-xs text-muted-foreground">
                共 <span className="font-mono tabular-nums">{total}</span> 条
              </span>
            </div>

            {items.length === 0 ? (
              <p
                className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground"
              >
                还没有修订记录。每次晋升、改写、退居冷库或回滚都会在这里留痕。
              </p>
            ) : (
              <ol
                className="max-h-[420px] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card"
              >
                {items.map((item: CanvasRevisionItem) => {
                  const isCurrent: boolean = item.revision === revision;
                  return (
                    <li
                      key={item.id}
                      className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            {`r${item.revision}`}
                          </span>
                          <Badge variant={item.action === 'rollback' ? 'secondary' : 'outline'}>
                            {CANVAS_ACTION_LABELS[item.action]}
                          </Badge>
                          {isCurrent && <Badge variant="secondary">当前版本</Badge>}
                          {hasText(item.section) && (
                            <span className="text-xs text-muted-foreground">
                              {`小节：${item.section}`}
                            </span>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {formatDateTime(item.createdAt)}
                          </span>
                        </div>

                        {hasText(item.newText) && (
                          <p className="text-sm break-words">{clip(item.newText, PREVIEW_MAX)}</p>
                        )}

                        {hasText(item.reason) && (
                          <p className="text-xs text-muted-foreground">{`理由：${item.reason}`}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {hasText(item.sourceRef) && (
                            <span className="font-mono break-all">{item.sourceRef}</span>
                          )}
                          {item.refs.length > 0 && (
                            <span>{`已验证引用 ${item.refs.length} 条`}</span>
                          )}
                          {item.unverifiedRefs.length > 0 && (
                            <Badge variant="destructive" title={item.unverifiedRefs.join('，')}>
                              {`未验证 ${item.unverifiedRefs.length} 条`}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        disabled={isCurrent || rollbackMutation.isPending}
                        aria-label={`还原到版本 r${item.revision}`}
                        onClick={() => setRollbackTarget(item)}
                      >
                        <RotateCcw aria-hidden />
                        {isCurrent ? '当前版本' : '还原到此版本'}
                      </Button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </>
      )}

      <CanvasActionDialog
        bankId={bankId}
        action={dialogAction}
        onClose={() => setDialogAction(null)}
      />

      <AlertDialog
        open={rollbackTarget !== null}
        onOpenChange={(open: boolean): void => {
          if (!open && !rollbackMutation.isPending) setRollbackTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {`还原到版本 r${rollbackTarget?.revision ?? 0}？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              会生成一个新的 revision，并把画布内容恢复为该版本内容；当前版本仍保留在历史里，可再次还原。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rollbackMutation.isPending}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={rollbackMutation.isPending}
              onClick={(event: MouseEvent) => {
                event.preventDefault();
                if (rollbackTarget !== null) rollbackMutation.mutate(rollbackTarget.revision);
              }}
            >
              {rollbackMutation.isPending && <Loader2 className="animate-spin" aria-hidden />}
              确认还原
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

export default CanvasPanel;

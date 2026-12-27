import { useState } from 'react';
import type { MouseEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { History, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import type {
  LedgerRevisionItem,
  LedgerRollbackResult,
} from '@shared/api.interface';
import { LEDGER_MODE_LABELS } from '@shared/api.interface';
import { rollbackLedger } from '@client/src/api/memory/canvas';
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
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';

interface LedgerHistoryListProps {
  bankId: string;
  windowKey: string;
  /** 当前小账本版本；用于标记「当前版本」并禁用其还原按钮 */
  revision: number;
  items: LedgerRevisionItem[];
  total: number;
}

const hasText = (value: string | null): value is string =>
  value !== null && value.trim() !== '';

const LedgerHistoryList = ({
  bankId,
  windowKey,
  revision,
  items,
  total,
}: LedgerHistoryListProps) => {
  const queryClient = useQueryClient();
  const [rollbackTarget, setRollbackTarget] = useState<LedgerRevisionItem | null>(null);

  const rollbackMutation = useMutation<LedgerRollbackResult, unknown, number>({
    mutationFn: (target: number) => rollbackLedger({ bankId, windowKey, revision: target }),
    retry: false,
    onSuccess: async (result: LedgerRollbackResult): Promise<void> => {
      toast.success(`已还原到 r${result.rolledBackTo}，当前版本为 r${result.revision}`);
      setRollbackTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['v3-ledger', bankId, windowKey] });
      await queryClient.invalidateQueries({ queryKey: ['v3-ledger-history', bankId, windowKey] });
      await queryClient.invalidateQueries({ queryKey: ['v3-ledgers', bankId] });
    },
    onError: (err: unknown): void => {
      toast.error(getErrorMessage(err, '还原小账本版本失败'));
    },
  });

  return (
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
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          该窗口还没有修订记录。每次写入或回滚都会在这里留痕。
        </p>
      ) : (
        <ol className="max-h-[420px] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card">
          {items.map((item: LedgerRevisionItem) => {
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
                    <Badge variant={item.mode === 'rollback' ? 'secondary' : 'outline'}>
                      {LEDGER_MODE_LABELS[item.mode]}
                    </Badge>
                    {isCurrent && <Badge variant="secondary">当前版本</Badge>}
                    {hasText(item.section) && (
                      <span className="text-xs text-muted-foreground">{`小节：${item.section}`}</span>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(item.createdAt)}
                    </span>
                  </div>
                  {hasText(item.summary) && (
                    <p className="text-sm break-words">{item.summary}</p>
                  )}
                  {hasText(item.reason) && (
                    <p className="text-xs text-muted-foreground">{`理由：${item.reason}`}</p>
                  )}
                  {hasText(item.commandId) && (
                    <p className="font-mono text-xs break-all text-muted-foreground">
                      {`命令：${item.commandId}`}
                    </p>
                  )}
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

      <AlertDialog
        open={rollbackTarget !== null}
        onOpenChange={(open: boolean): void => {
          if (!open && !rollbackMutation.isPending) setRollbackTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {`还原窗口「${windowKey}」到版本 r${rollbackTarget?.revision ?? 0}？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              会生成一个新的 revision，并把该窗口小账本的内容恢复为该版本内容；当前内容仍保留在历史里，可再次还原。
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
    </div>
  );
};

export default LedgerHistoryList;

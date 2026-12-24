import type { MouseEvent } from 'react';
import { Ban, Loader2, RotateCcw } from 'lucide-react';
import type { OperationTask } from '@shared/api.interface';
import { Button } from '@client/src/components/ui/button';
import { cancelHint, isTerminalStatus, retryHint } from './operation-helpers';
import { useOperationActions } from './use-operation-actions';

interface OperationActionsProps {
  task: OperationTask;
  /** button 用于详情抽屉（带文字），icon 用于表格行内 */
  variant?: 'icon' | 'button';
}

const OperationActions = ({ task, variant = 'icon' }: OperationActionsProps) => {
  const { cancel, retry, isCancelling, isRetrying } = useOperationActions();
  const cancelling: boolean = isCancelling(task);
  const retrying: boolean = isRetrying(task);
  const cancelDisabled: boolean =
    !task.cancellable || isTerminalStatus(task.status) || cancelling || retrying;
  const retryDisabled: boolean = !task.retryable || cancelling || retrying;
  const cancelTitle: string = cancelHint(task);
  const retryTitle: string = retryHint(task);
  const handleCancel = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    cancel(task);
  };
  const handleRetry = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    retry(task);
  };

  if (variant === 'button') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex" title={cancelTitle}>
          <Button
            variant="outline"
            size="sm"
            aria-label={`取消任务：${task.title}`}
            disabled={cancelDisabled}
            onClick={handleCancel}
          >
            {cancelling ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Ban className="mr-1 h-4 w-4" aria-hidden />
            )}
            取消
          </Button>
        </span>
        <span className="inline-flex" title={retryTitle}>
          <Button
            variant="outline"
            size="sm"
            aria-label={`重试任务：${task.title}`}
            disabled={retryDisabled}
            onClick={handleRetry}
          >
            {retrying ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RotateCcw className="mr-1 h-4 w-4" aria-hidden />
            )}
            重试
          </Button>
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <span className="inline-flex" title={cancelTitle}>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label={`取消任务：${task.title}`}
          disabled={cancelDisabled}
          onClick={handleCancel}
        >
          {cancelling ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Ban className="h-4 w-4" aria-hidden />
          )}
        </Button>
      </span>
      <span className="inline-flex" title={retryTitle}>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label={`重试任务：${task.title}`}
          disabled={retryDisabled}
          onClick={handleRetry}
        >
          {retrying ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <RotateCcw className="h-4 w-4" aria-hidden />
          )}
        </Button>
      </span>
    </div>
  );
};

export default OperationActions;

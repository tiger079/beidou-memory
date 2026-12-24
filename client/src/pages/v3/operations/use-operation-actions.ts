import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { OperationActionResult, OperationTask } from '@shared/api.interface';
import { cancelOperation, retryOperation } from '@client/src/api/memory/v193';
import { getErrorMessage } from '@client/src/utils/api-error';

export interface OperationActionsState {
  cancel: (task: OperationTask) => void;
  retry: (task: OperationTask) => void;
  isCancelling: (task: OperationTask) => boolean;
  isRetrying: (task: OperationTask) => boolean;
}

/**
 * 取消 / 重试统一入口：成功回显后端 note，失败（含 409）展示后端 message，
 * 成功后失效 ['operations'] 让四类任务表一起刷新。
 */
export const useOperationActions = (): OperationActionsState => {
  const queryClient = useQueryClient();
  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['operations'] });
  };

  const cancelMutation = useMutation<OperationActionResult, unknown, OperationTask>({
    mutationFn: (task: OperationTask): Promise<OperationActionResult> =>
      cancelOperation({ kind: task.kind, id: task.id, bankId: task.bankId }),
    retry: false,
    onSuccess: (result: OperationActionResult): void => {
      toast.success(result.note);
      invalidate();
    },
    onError: (error: unknown): void => {
      toast.error(getErrorMessage(error, '取消失败，请稍后重试'));
    },
  });

  const retryMutation = useMutation<OperationActionResult, unknown, OperationTask>({
    mutationFn: (task: OperationTask): Promise<OperationActionResult> =>
      retryOperation({ kind: task.kind, id: task.id, bankId: task.bankId }),
    retry: false,
    onSuccess: (result: OperationActionResult): void => {
      toast.success(result.note);
      invalidate();
    },
    onError: (error: unknown): void => {
      toast.error(getErrorMessage(error, '重试失败，请稍后重试'));
    },
  });

  return {
    cancel: (task: OperationTask): void => cancelMutation.mutate(task),
    retry: (task: OperationTask): void => retryMutation.mutate(task),
    isCancelling: (task: OperationTask): boolean =>
      cancelMutation.isPending && cancelMutation.variables?.id === task.id,
    isRetrying: (task: OperationTask): boolean =>
      retryMutation.isPending && retryMutation.variables?.id === task.id,
  };
};

import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import type {
  OperationKind,
  OperationStatus,
  OperationTask,
  OperationTaskList,
} from '@shared/api.interface';
import { listOperations } from '@client/src/api/memory/v193';
import { getErrorMessage } from '@client/src/utils/api-error';

/** 统一任务接口的固定页长：一次取 50 行，总数以后端 total 为准 */
export const OPERATIONS_PAGE_SIZE = 50;

export interface UseOperationsTasksOptions {
  bankId?: string;
  kind?: OperationKind;
  status?: OperationStatus;
  enabled?: boolean;
}

export interface UseOperationsTasksResult {
  tasks: OperationTask[];
  total: number;
  loading: boolean;
  error: string;
  pageSize: number;
  refetch: () => void;
}

export const useOperationsTasks = (
  options: UseOperationsTasksOptions = {},
): UseOperationsTasksResult => {
  const { bankId, kind, status, enabled = true } = options;
  const query: UseQueryResult<OperationTaskList> = useQuery<OperationTaskList>({
    queryKey: ['operations', bankId ?? 'all', kind ?? 'all', status ?? 'all'],
    enabled,
    queryFn: (): Promise<OperationTaskList> =>
      listOperations({ bankId, kind, status, pageSize: OPERATIONS_PAGE_SIZE }),
  });

  const tasks: OperationTask[] = query.data?.items ?? [];

  return {
    tasks,
    total: query.data?.total ?? 0,
    loading: query.isLoading,
    error: query.isError ? getErrorMessage(query.error, '加载任务列表失败') : '',
    pageSize: OPERATIONS_PAGE_SIZE,
    refetch: (): void => {
      void query.refetch();
    },
  };
};

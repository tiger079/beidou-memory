import type { OperationStatus, OperationTask } from '@shared/api.interface';
import { OPERATION_STATUS_LABELS } from '@shared/api.interface';

const TERMINAL_STATUSES: OperationStatus[] = ['completed', 'failed', 'cancelled'];

export const isTerminalStatus = (status: OperationStatus): boolean =>
  TERMINAL_STATUSES.includes(status);

/** 进度：有总条数时按完成条数折算，否则按状态给粗略值，未开始/未知返回 null */
export const taskProgress = (task: OperationTask): number | null => {
  if (task.itemsTotal > 0) {
    const done: number = Math.min(Math.max(task.itemsDone, 0), task.itemsTotal);
    return Math.round((done / task.itemsTotal) * 100);
  }
  if (task.status === 'completed') return 100;
  if (task.status === 'queued') return 0;
  return null;
};

export const taskDurationMs = (task: OperationTask): number | null => {
  if (task.endedAt === null) return null;
  const duration: number = new Date(task.endedAt).getTime() - new Date(task.startedAt).getTime();
  return Number.isFinite(duration) ? Math.max(0, duration) : null;
};

export const taskDurationLabel = (task: OperationTask): string => {
  if (task.status === 'running' || task.status === 'queued') return '进行中';
  const ms: number | null = taskDurationMs(task);
  if (ms === null) return '—';
  if (ms < 1000) return '<1s';
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  return `${Math.round(ms / 60_000)}m`;
};

const cancelKindHint = (task: OperationTask): string => {
  if (task.kind === 'retain') return '取消后不再写入；已发出的在途 LLM 调用无法中断';
  if (task.kind === 'document') return '取消后该导入不再继续处理';
  return '取消后该运行不再继续';
};

const cancelBlockedReason = (task: OperationTask): string => {
  if (isTerminalStatus(task.status)) {
    return `任务${OPERATION_STATUS_LABELS[task.status]}，不能再取消`;
  }
  if (task.kind === 'retain') return '只对排队或提取中的写入有效';
  if (task.kind === 'document') return '只对待处理或处理中的导入有效';
  return '只对运行中的任务有效';
};

/** 取消按钮的 title：可取消时说明后果，不可取消时说明原因 */
export const cancelHint = (task: OperationTask): string =>
  task.cancellable && !isTerminalStatus(task.status)
    ? cancelKindHint(task)
    : cancelBlockedReason(task);

const retryKindHint = (task: OperationTask): string => {
  if (task.kind === 'retain') return '按审计行保留的异步信封重新排队提取';
  if (task.kind === 'document') {
    return '重试只把状态重置为待处理，正文不会自动回填，必要时重新发起导入';
  }
  return '异步重新提交该任务';
};

const retryBlockedReason = (task: OperationTask): string => {
  if (task.kind === 'retain') return '未保留可重放正文，无法重试';
  if (task.kind === 'document') return '只有失败或已取消的导入可以重试';
  return '只有失败或已取消的任务可以重试';
};

/** 重试按钮的 title：可重试时说明会发生什么，不可重试时说明原因 */
export const retryHint = (task: OperationTask): string =>
  task.retryable ? retryKindHint(task) : retryBlockedReason(task);

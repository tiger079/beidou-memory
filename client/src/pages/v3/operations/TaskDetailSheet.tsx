import type { OperationTask } from '@shared/api.interface';
import { OPERATION_KIND_LABELS } from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@client/src/components/ui/sheet';
import { formatDateTime } from '@client/src/utils/format';
import OperationActions from './OperationActions';
import { cancelHint, retryHint, taskDurationLabel, taskProgress } from './operation-helpers';
import { OperationProgress, OperationStatusBadge } from './OperationBadges';

interface TaskDetailSheetProps {
  task: OperationTask | null;
  onClose: () => void;
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2 last:border-0">
    <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words text-right text-sm text-foreground">{children}</dd>
  </div>
);

const styleClass =
  'max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border/70 bg-muted/20 p-3 text-xs leading-5 text-muted-foreground';

const TaskDetailSheet = ({ task, onClose }: TaskDetailSheetProps) => (
  <Sheet
    open={task !== null}
    onOpenChange={(open: boolean) => {
      if (!open) onClose();
    }}
  >
    <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
      {task !== null && (
        <>
          <SheetHeader className="pr-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{OPERATION_KIND_LABELS[task.kind]}</Badge>
              <OperationStatusBadge status={task.status} />
            </div>
            <SheetTitle className="mt-2 break-words text-base">{task.title}</SheetTitle>
            <SheetDescription>
              任务字段来自统一任务接口；没有对应数据的字段显示「—」。
            </SheetDescription>
          </SheetHeader>

          <dl className="mt-2">
            <Field label="任务 ID">
              <span className="break-all font-mono text-xs">{task.id}</span>
            </Field>
            <Field label="记忆库">{task.bankName || '—'}</Field>
            <Field label="进度">
              <div className="w-48">
                <OperationProgress value={taskProgress(task)} />
              </div>
            </Field>
            <Field label="开始时间">{formatDateTime(task.startedAt)}</Field>
            <Field label="结束时间">{formatDateTime(task.endedAt)}</Field>
            <Field label="耗时">{taskDurationLabel(task)}</Field>
            <Field label="条数">
              {task.itemsTotal > 0 ? `${task.itemsDone} / ${task.itemsTotal}` : task.itemsDone}
            </Field>
          </dl>

          <div className="mt-4">
            <p className="mb-2 text-xs font-medium text-muted-foreground">明细</p>
            {task.detail === '' ? (
              <p className="text-xs text-muted-foreground">—</p>
            ) : (
              <pre className={styleClass}>{task.detail}</pre>
            )}
          </div>

          <div className="mt-4 rounded-lg border border-border/70 bg-background/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">任务动作</p>
              <OperationActions task={task} variant="button" />
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              取消：{cancelHint(task)}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              重试：{retryHint(task)}
            </p>
          </div>
        </>
      )}
    </SheetContent>
  </Sheet>
);

export default TaskDetailSheet;

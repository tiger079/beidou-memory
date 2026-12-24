import { Badge } from '@client/src/components/ui/badge';
import type { OperationStatus } from '@shared/api.interface';
import { OPERATION_STATUS_LABELS } from '@shared/api.interface';

const STATUS_TONE: Record<OperationStatus, string> = {
  queued: 'border-border bg-muted/40 text-muted-foreground',
  running: 'border-warning/40 bg-warning/10 text-warning',
  completed: 'border-success/40 bg-success/10 text-success',
  failed: 'border-destructive/40 bg-destructive/10 text-destructive',
  cancelled: 'border-border bg-muted/30 text-muted-foreground',
};

export const OperationStatusBadge = ({ status }: { status: OperationStatus }) => (
  <Badge variant="outline" className={STATUS_TONE[status]}>
    {OPERATION_STATUS_LABELS[status]}
  </Badge>
);

export const OperationProgress = ({ value }: { value: number | null }) => {
  if (value === null) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  const safe: number = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-valuenow={safe}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-[2px] min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full bg-primary/70" style={{ width: `${safe}%` }} />
      </div>
      <span className="w-9 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
        {safe}%
      </span>
    </div>
  );
};

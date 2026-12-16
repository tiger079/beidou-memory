import { CheckCircle2, CircleDashed, TriangleAlert } from 'lucide-react';
import type {
  SetupCheckStatus,
  SetupFixActionInfo,
  SetupFixGroupSnapshot,
  SetupFixJob,
  SetupFixStep,
} from '@client/src/api/deploy-health/types';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { FIX_PHASE_META, STATUS_META } from './status-meta';

interface SetupFixJobPanelProps {
  job: SetupFixJob;
  actions: SetupFixActionInfo[];
}

const StatusBadge: React.FC<{ status: SetupCheckStatus }> = ({ status }) => {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-xs font-semibold ${meta.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden />
      {meta.label}
    </span>
  );
};

const SetupFixJobPanel: React.FC<SetupFixJobPanelProps> = ({ job, actions }) => {
  const actionLabel: string =
    actions.find((action: SetupFixActionInfo) => action.id === job.action)?.label ??
    job.action;
  const phase = FIX_PHASE_META[job.phase];
  const afterById: Map<string, SetupFixGroupSnapshot> = new Map(
    (job.after ?? []).map((snapshot: SetupFixGroupSnapshot) => [
      snapshot.id,
      snapshot,
    ]),
  );
  const running: boolean = job.phase === 'running';

  return (
    <section
      className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5"
      aria-label="修复任务状态"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-xs text-muted-foreground">
            jobId {job.jobId}
          </span>
          <h2 className="truncate text-base font-medium">修复任务 · {actionLabel}</h2>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs font-semibold ${phase.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${phase.dot}`} aria-hidden />
          {phase.label}
        </span>
      </header>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          {running ? (
            <CircleDashed className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
          )}
          {running
            ? `已执行 ${job.steps.length} 步 · 每 2.5 秒刷新`
            : `共 ${job.steps.length} 步`}
        </span>
        <span>开始 {new Date(job.startedAt).toLocaleTimeString('zh-CN')}</span>
        <span>耗时 {job.durationMs === null ? '进行中' : `${job.durationMs} ms`}</span>
      </div>

      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-2 font-mono text-xs text-muted-foreground">
          <span>检查项</span>
          <span>修复前</span>
          <span>修复后</span>
        </div>
        {job.before.map((snapshot: SetupFixGroupSnapshot) => {
          const after: SetupFixGroupSnapshot | null =
            afterById.get(snapshot.id) ?? null;
          const changed: boolean =
            after !== null && after.status !== snapshot.status;
          return (
            <div
              key={snapshot.id}
              className="flex flex-col gap-2 rounded-2xl border border-border/60 p-3"
            >
              <div className="grid grid-cols-3 items-center gap-2">
                <span className="truncate text-sm">{snapshot.title}</span>
                <StatusBadge status={snapshot.status} />
                {after !== null ? (
                  <StatusBadge status={after.status} />
                ) : (
                  <span className="flex items-center gap-1.5">
                    <Skeleton className="h-5 w-14 rounded-full" />
                    <span className="font-mono text-xs text-muted-foreground">
                      复检中…
                    </span>
                  </span>
                )}
              </div>
              {(snapshot.headline.length > 0 ||
                (after !== null && after.headline.length > 0)) && (
                <p className="break-words font-mono text-xs text-muted-foreground">
                  {after !== null && after.headline !== snapshot.headline
                    ? `${snapshot.headline} → ${after.headline}`
                    : snapshot.headline}
                </p>
              )}
              {changed && after !== null && (
                <p className="font-mono text-xs text-emerald-300">
                  状态变化：{STATUS_META[snapshot.status].label} →{' '}
                  {STATUS_META[after.status].label}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {job.improved === true && (
        <p className="flex items-center gap-1.5 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          关联组已转为正常
        </p>
      )}
      {job.improved === false && job.phase === 'succeeded' && (
        <p className="text-sm text-muted-foreground">
          动作执行成功，但关联组状态未变（可能有其它阻塞项，展开卡片详情看 findings）
        </p>
      )}

      {job.steps.length > 0 && (
        <ol className="flex flex-col gap-1.5 border-t border-border pt-3">
          {job.steps.map((step: SetupFixStep, index: number) => (
            <li
              key={`${step.name}-${index}`}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground"
            >
              <span className="text-foreground/80">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="text-foreground">{step.name}</span>
              <span>{step.concurrent ? '并发（事务外）' : '事务内'}</span>
              <span>{step.durationMs} ms</span>
              <span>{step.rows} 行</span>
              {step.note.length > 0 && (
                <span className="break-words">{step.note}</span>
              )}
            </li>
          ))}
        </ol>
      )}

      {job.error !== null && (
        <div className="flex flex-col gap-1.5 rounded-2xl border border-destructive/40 bg-destructive/10 p-3">
          <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-destructive">
            <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
            {job.error.code}
          </span>
          <span className="break-words text-sm text-destructive">
            {job.error.message}
          </span>
          {job.error.hint !== null && job.error.hint.length > 0 && (
            <span className="whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">
              {job.error.hint}
            </span>
          )}
          <span className="font-mono text-xs text-muted-foreground">
            jobId {job.jobId}（查服务端日志用这个）
          </span>
        </div>
      )}

      {job.note !== null && job.note.length > 0 && (
        <p className="break-words font-mono text-xs text-muted-foreground">
          {job.note}
        </p>
      )}
    </section>
  );
};

export default SetupFixJobPanel;

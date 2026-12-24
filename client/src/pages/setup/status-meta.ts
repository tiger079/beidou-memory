import type {
  SetupCheckStatus,
  SetupFixPhase,
} from '@client/src/api/deploy-health/types';

/** 体检状态配色：只用于 badge 与文字（AGENTS 设计约束：状态色不做大面积填充）。 */
export const STATUS_META: Record<
  SetupCheckStatus,
  { labelKey: string; badge: string; dot: string }
> = {
  ok: {
    labelKey: 'setupHealth.status.ok',
    badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  warn: {
    labelKey: 'setupHealth.status.warn',
    badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    dot: 'bg-amber-400',
  },
  fail: {
    labelKey: 'setupHealth.status.fail',
    badge: 'border-destructive/40 bg-destructive/10 text-destructive',
    dot: 'bg-destructive',
  },
  unknown: {
    labelKey: 'setupHealth.status.unknown',
    badge: 'border-border bg-secondary/40 text-muted-foreground',
    dot: 'bg-muted-foreground',
  },
  skip: {
    labelKey: 'setupHealth.status.skip',
    badge: 'border-border bg-secondary/40 text-muted-foreground',
    dot: 'bg-muted-foreground',
  },
};

/** 修复任务阶段：running 用琥珀色 + 脉冲点表示仍在进行。 */
export const FIX_PHASE_META: Record<
  SetupFixPhase,
  { labelKey: string; badge: string; dot: string }
> = {
  running: {
    labelKey: 'setupHealth.phase.running',
    badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    dot: 'bg-amber-400 animate-pulse',
  },
  succeeded: {
    labelKey: 'setupHealth.phase.succeeded',
    badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  failed: {
    labelKey: 'setupHealth.phase.failed',
    badge: 'border-destructive/40 bg-destructive/10 text-destructive',
    dot: 'bg-destructive',
  },
};

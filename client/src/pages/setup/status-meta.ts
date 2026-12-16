import type {
  SetupCheckStatus,
  SetupFixPhase,
} from '@client/src/api/deploy-health/types';

/** 体检状态配色：只用于 badge 与文字（AGENTS 设计约束：状态色不做大面积填充）。 */
export const STATUS_META: Record<
  SetupCheckStatus,
  { label: string; badge: string; dot: string }
> = {
  ok: {
    label: '正常',
    badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  warn: {
    label: '告警',
    badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    dot: 'bg-amber-400',
  },
  fail: {
    label: '异常',
    badge: 'border-destructive/40 bg-destructive/10 text-destructive',
    dot: 'bg-destructive',
  },
  unknown: {
    label: '未判定',
    badge: 'border-border bg-secondary/40 text-muted-foreground',
    dot: 'bg-muted-foreground',
  },
  skip: {
    label: '跳过',
    badge: 'border-border bg-secondary/40 text-muted-foreground',
    dot: 'bg-muted-foreground',
  },
};

/** 修复任务阶段：running 用琥珀色 + 脉冲点表示仍在进行。 */
export const FIX_PHASE_META: Record<
  SetupFixPhase,
  { label: string; badge: string; dot: string }
> = {
  running: {
    label: '执行中',
    badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    dot: 'bg-amber-400 animate-pulse',
  },
  succeeded: {
    label: '已完成',
    badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  failed: {
    label: '失败',
    badge: 'border-destructive/40 bg-destructive/10 text-destructive',
    dot: 'bg-destructive',
  },
};

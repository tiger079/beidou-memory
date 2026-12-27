import type { QueryClient } from '@tanstack/react-query';
import type {
  EvolutionAblationCard,
  EvolutionTrialStatus,
  EvolutionTrialView,
  SkillCardStatus,
} from '@shared/api.interface';
import {
  EVOLUTION_TRIAL_STATUS_LABELS,
  SKILL_CARD_STATUS_LABELS,
  isSkillCardStatus,
} from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';
import { Skeleton } from '@client/src/components/ui/skeleton';

/** 试验状态徽标：语义 token（warning / success / destructive / info），不写死颜色 */
export const TRIAL_STATUS_BADGE_CLASS: Record<EvolutionTrialStatus, string> = {
  registered: 'border-transparent bg-warning/15 text-warning',
  accepted: 'border-transparent bg-success/15 text-success',
  rejected: 'border-transparent bg-destructive/15 text-destructive',
  rolled_back: 'border-transparent bg-info/15 text-info',
};

/** 技能卡状态徽标：与技能卡页同一套语义色 */
export const SKILL_STATUS_BADGE_CLASS: Record<SkillCardStatus, string> = {
  candidate: 'border-transparent bg-warning/15 text-warning',
  active: 'border-transparent bg-success/15 text-success',
  archived: 'border-transparent bg-muted text-muted-foreground',
};

export interface VerdictBadgeMeta {
  label: string;
  className: string;
}

/** 消融裁决徽标：keep 保留 / retire_candidate 建议退役 / protected_redline 红线保护 */
export const VERDICT_BADGE_META: Record<
  EvolutionAblationCard['verdict'],
  VerdictBadgeMeta
> = {
  keep: {
    label: '保留',
    className: 'border-transparent bg-success/15 text-success',
  },
  retire_candidate: {
    label: '建议退役',
    className: 'border-transparent bg-warning/15 text-warning',
  },
  protected_redline: {
    label: '红线保护',
    className: 'border-transparent bg-info/15 text-info',
  },
};

export const TrialStatusBadge = ({
  status,
}: {
  status: EvolutionTrialStatus;
}) => (
  <Badge variant="outline" className={TRIAL_STATUS_BADGE_CLASS[status]}>
    {EVOLUTION_TRIAL_STATUS_LABELS[status]}
  </Badge>
);

export const SkillStatusBadge = ({ status }: { status: SkillCardStatus }) => (
  <Badge variant="outline" className={SKILL_STATUS_BADGE_CLASS[status]}>
    {SKILL_CARD_STATUS_LABELS[status]}
  </Badge>
);

export const VerdictBadge = ({
  verdict,
}: {
  verdict: EvolutionAblationCard['verdict'];
}) => {
  const meta: VerdictBadgeMeta = VERDICT_BADGE_META[verdict];
  return (
    <Badge variant="outline" className={meta.className}>
      {meta.label}
    </Badge>
  );
};

interface SummaryTileProps {
  label: string;
  value: string;
  hint: string;
  loading: boolean;
}

/** 摘要块：与心智模型页同构（放在 data-ai-section-type="card-stat" 容器内） */
export const SummaryTile = ({
  label,
  value,
  hint,
  loading,
}: SummaryTileProps) => (
  <div className="bd-card rounded-2xl border border-border bg-card px-4 py-3">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    {loading ? (
      <Skeleton className="mt-2 h-7 w-20" />
    ) : (
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
        {value}
      </p>
    )}
    <p className="mt-1 text-xs leading-5 text-muted-foreground">{hint}</p>
  </div>
);

export const SectionLabel = ({ children }: { children: string }) => (
  <span className="text-xs font-medium text-muted-foreground">{children}</span>
);

export const clipText = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

export const numberOf = (
  record: Record<string, unknown>,
  key: string,
): number | null => {
  const value: unknown = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

export const stringOf = (
  record: Record<string, unknown>,
  key: string,
): string | null => {
  const value: unknown = record[key];
  return typeof value === 'string' ? value : null;
};

/** 实测差异摘要：tokensSaved / replayEta / tokenReductionPct 有则展示，都没有显示「—」 */
export const summarizeMeasuredDelta = (
  delta: Record<string, unknown>,
): string => {
  const parts: string[] = [];
  const tokensSaved: number | null = numberOf(delta, 'tokensSaved');
  if (tokensSaved !== null) {
    parts.push(`节省 ${tokensSaved.toLocaleString('zh-CN')} token`);
  }
  const replayEta: number | null = numberOf(delta, 'replayEta');
  if (replayEta !== null) parts.push(`回放 η ${replayEta.toFixed(4)}`);
  const tokenReductionPct: number | null = numberOf(
    delta,
    'tokenReductionPct',
  );
  if (tokenReductionPct !== null) {
    parts.push(`token 缩减 ${tokenReductionPct}%`);
  }
  return parts.length > 0 ? parts.join('，') : '—';
};

/** 目标卡展示：卡片被删后 targetName 为 null，退回 targetId 前 8 位 */
export const trialTargetLabel = (trial: EvolutionTrialView): string => {
  if (trial.targetName !== null && trial.targetName.length > 0) {
    return trial.targetName;
  }
  return `卡片已删除（${trial.targetId.slice(0, 8)}）`;
};

export interface SnapshotSummary {
  status: string;
  eta: string;
  trials: string;
  version: string;
  guide: string;
  procedureSteps: number;
  parameters: number;
  examples: number;
  restoredFromVersion: string | null;
}

export const summarizeSnapshot = (
  snapshot: Record<string, unknown>,
): SnapshotSummary => {
  const rawStatus: string = stringOf(snapshot, 'status') ?? '';
  const status: string = isSkillCardStatus(rawStatus)
    ? SKILL_CARD_STATUS_LABELS[rawStatus]
    : rawStatus !== ''
      ? rawStatus
      : '—';
  const etaValue: number | null = numberOf(snapshot, 'eta');
  const attempted: number | null = numberOf(snapshot, 'trialsAttempted');
  const passed: number | null = numberOf(snapshot, 'trialsPassed');
  const versionValue: number | null = numberOf(snapshot, 'version');
  const restoredValue: number | null = numberOf(
    snapshot,
    'restoredFromVersion',
  );
  const guideRaw: string = stringOf(snapshot, 'invocationGuide') ?? '';
  const procedureSteps: number = Array.isArray(snapshot.procedure)
    ? snapshot.procedure.length
    : 0;
  const parameters: number = Array.isArray(snapshot.parameters)
    ? snapshot.parameters.length
    : 0;
  const examples: number = Array.isArray(snapshot.examples)
    ? snapshot.examples.length
    : 0;
  return {
    status,
    eta: etaValue === null ? '—' : etaValue.toFixed(2),
    trials:
      attempted !== null && passed !== null ? `${passed}/${attempted}` : '—',
    version: versionValue === null ? '—' : `v${versionValue}`,
    guide:
      guideRaw.trim().length > 0
        ? clipText(guideRaw.trim(), 120)
        : '（空）',
    procedureSteps,
    parameters,
    examples,
    restoredFromVersion: restoredValue === null ? null : `v${restoredValue}`,
  };
};

interface SnapshotSummaryCardProps {
  label: string;
  snapshot: Record<string, unknown>;
}

/** 快照关键字段摘要（details 折叠，不整段展开两个大 JSON） */
export const SnapshotSummaryCard = ({
  label,
  snapshot,
}: SnapshotSummaryCardProps) => {
  const summary: SnapshotSummary = summarizeSnapshot(snapshot);
  return (
    <details className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
      <summary className="cursor-pointer text-sm text-foreground">
        {label}
      </summary>
      <dl className="mt-2 grid gap-1.5 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">状态</dt>
          <dd className="mt-0.5 text-foreground">{summary.status}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">η 与试验</dt>
          <dd className="mt-0.5 font-mono tabular-nums text-foreground">
            {summary.eta}，{summary.trials}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">版本</dt>
          <dd className="mt-0.5 font-mono tabular-nums text-foreground">
            {summary.version}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">结构规模</dt>
          <dd className="mt-0.5 text-foreground">
            步骤 {summary.procedureSteps} 条，参数 {summary.parameters} 条，示例{' '}
            {summary.examples} 条
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">invocationGuide 摘要</dt>
          <dd className="mt-0.5 break-words text-foreground">
            {summary.guide}
          </dd>
        </div>
        {summary.restoredFromVersion !== null && (
          <div>
            <dt className="text-muted-foreground">还原自版本</dt>
            <dd className="mt-0.5 font-mono tabular-nums text-foreground">
              {summary.restoredFromVersion}
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">
        只列关键字段摘要，完整快照随试验记录保存。
      </p>
    </details>
  );
};

/** 试验相关缓存统一失效：消融报告、试验列表与详情、技能卡列表与可选卡 */
export const invalidateEvolutionQueries = async (
  queryClient: QueryClient,
  bankId: string,
): Promise<void> => {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: ['v3-evolution-ablation', bankId],
    }),
    queryClient.invalidateQueries({ queryKey: ['v3-evolution-trials'] }),
    queryClient.invalidateQueries({
      queryKey: ['v3-evolution-card-options', bankId],
    }),
    queryClient.invalidateQueries({ queryKey: ['v3-skill-cards'] }),
    // 现有技能卡页（v3 BankSkillsPage）仍在用的缓存键，一并失效以覆盖受影响数据
    queryClient.invalidateQueries({ queryKey: ['memory', 'skill-cards'] }),
  ]);
};

import { useQuery } from '@tanstack/react-query';
import type { EvolutionTrialView } from '@shared/api.interface';
import { EVOLUTION_ACTION_LABELS } from '@shared/api.interface';
import { getEvolutionTrial } from '@client/src/api/memory/evolution';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import {
  SectionLabel,
  SnapshotSummaryCard,
  TrialStatusBadge,
  trialTargetLabel,
} from './evolution-shared';

interface TrialDetailDialogProps {
  bankId: string;
  trialId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface JsonBlockProps {
  label: string;
  value: Record<string, unknown>;
}

const JsonBlock = ({ label, value }: JsonBlockProps) => (
  <div className="flex flex-col gap-1.5">
    <SectionLabel>{label}</SectionLabel>
    <pre className="max-h-48 overflow-auto rounded-lg border border-border/70 bg-muted/20 p-3 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-foreground">
      {JSON.stringify(value, null, 2)}
    </pre>
  </div>
);

const TrialDetailDialog = ({
  bankId,
  trialId,
  open,
  onOpenChange,
}: TrialDetailDialogProps) => {
  const query = useQuery<EvolutionTrialView>({
    queryKey: ['v3-evolution-trials', 'detail', bankId, trialId],
    enabled: open && bankId !== '' && trialId !== '',
    retry: false,
    queryFn: () => getEvolutionTrial(bankId, trialId),
  });
  const trial: EvolutionTrialView | null = query.data ?? null;

  const renderBody = () => {
    if (query.isPending) {
      return (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      );
    }
    if (query.isError) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <span className="min-w-0 break-words text-destructive">
            {getErrorMessage(query.error, '加载试验详情失败')}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
          >
            重试
          </Button>
        </div>
      );
    }
    if (trial === null) return null;
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium break-words text-foreground">
            {trialTargetLabel(trial)}
          </span>
          <TrialStatusBadge status={trial.status} />
          <span className="text-xs text-muted-foreground">
            {EVOLUTION_ACTION_LABELS[trial.action]}
          </span>
        </div>

        <dl className="grid gap-2 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">试验 ID</dt>
            <dd className="mt-0.5 break-all font-mono text-foreground">
              {trial.id}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">提案编号</dt>
            <dd className="mt-0.5 break-all font-mono text-foreground">
              {trial.proposalId}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">目标技能卡</dt>
            <dd className="mt-0.5 break-all text-foreground">
              {trialTargetLabel(trial)}
              <span className="ml-1 font-mono text-muted-foreground">
                {trial.targetId}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">时间</dt>
            <dd className="mt-0.5 font-mono text-foreground">
              创建 {formatDateTime(trial.createdAt)}
              {trial.evaluatedAt === null
                ? '，尚未评估'
                : `，评估 ${formatDateTime(trial.evaluatedAt)}`}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-1.5">
          <SectionLabel>快照哈希</SectionLabel>
          <div className="grid gap-1.5 text-xs sm:grid-cols-2">
            <p className="break-all">
              <span className="text-muted-foreground">baselineHash：</span>
              <span className="font-mono text-foreground">
                {trial.baselineHash}
              </span>
            </p>
            <p className="break-all">
              <span className="text-muted-foreground">candidateHash：</span>
              <span className="font-mono text-foreground">
                {trial.candidateHash}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <SectionLabel>{`裁决原因（${trial.decisionReasons.length} 条）`}</SectionLabel>
          {trial.decisionReasons.length === 0 ? (
            <span className="text-sm text-muted-foreground">
              尚未评估，暂无裁决原因。
            </span>
          ) : (
            <ul className="flex flex-col gap-1">
              {trial.decisionReasons.map(
                (reason: string, index: number) => (
                  <li
                    key={`${trial.id}-reason-${index}`}
                    className="flex items-start gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-1.5 text-xs"
                  >
                    <span className="mt-0.5 shrink-0 font-mono tabular-nums text-muted-foreground">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0 break-words text-foreground">
                      {reason}
                    </span>
                  </li>
                ),
              )}
            </ul>
          )}
        </div>

        <JsonBlock
          label="prediction（可证伪预测）"
          value={trial.prediction}
        />
        <JsonBlock
          label="rollbackThresholds（回滚阈值）"
          value={trial.rollbackThresholds}
        />
        <JsonBlock label="guardrails（护栏）" value={trial.guardrails} />
        <JsonBlock
          label="measuredDelta（实测差异）"
          value={trial.measuredDelta}
        />

        <div className="flex flex-col gap-1.5">
          <SectionLabel>快照摘要</SectionLabel>
          <SnapshotSummaryCard
            label="基线快照（baselineSnapshot）"
            snapshot={trial.baselineSnapshot}
          />
          <SnapshotSummaryCard
            label="候选快照（candidateSnapshot）"
            snapshot={trial.candidateSnapshot}
          />
        </div>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>试验详情</DialogTitle>
          <DialogDescription>
            预注册快照、预测、回滚阈值、护栏与裁决结果；JSON 字段按原样格式化展示。
          </DialogDescription>
        </DialogHeader>
        {renderBody()}
      </DialogContent>
    </Dialog>
  );
};

export default TrialDetailDialog;

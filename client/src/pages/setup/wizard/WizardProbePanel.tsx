import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import {
  PROBE_ERROR_KIND_LABELS,
  type WizardProbeResult,
  type WizardProbeStep,
} from '@shared/setup-wizard';

interface ProbeRowProps {
  title: string;
  detail: string;
  step: WizardProbeStep | null;
}

const StepVerdict: React.FC<{ step: WizardProbeStep | null }> = ({ step }) => {
  if (step === null) {
    return <span className="font-mono text-xs text-muted-foreground">未探测</span>;
  }
  if (step.ok) {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-xs text-success">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
        {step.latencyMs !== null ? `延迟 ${String(step.latencyMs)}ms` : '可用'}
      </span>
    );
  }
  const label: string =
    step.errorKind !== null ? PROBE_ERROR_KIND_LABELS[step.errorKind] : '失败';
  return (
    <div className="flex flex-col gap-1">
      <span className="inline-flex items-center gap-1.5 font-mono text-xs text-destructive">
        <XCircle className="h-3.5 w-3.5" aria-hidden />
        {label}
        {step.status !== null ? ` · HTTP ${String(step.status)}` : ''}
      </span>
      <span className="break-words text-xs leading-relaxed text-muted-foreground">
        {step.error}
      </span>
      {step.errorKind === 'timeout' ? (
        <span className="text-xs leading-relaxed text-warning">
          首次调用可能较慢（冷启动），可直接重试。
        </span>
      ) : null}
    </div>
  );
};

const ProbeRow: React.FC<ProbeRowProps> = ({ title, detail, step }) => (
  <div className="flex flex-col gap-1 rounded-2xl border border-border bg-secondary/30 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm font-medium">{title}</span>
      <StepVerdict step={step} />
    </div>
    <span className="break-all font-mono text-xs text-muted-foreground">{detail}</span>
    {step !== null && step.baseUrl.length > 0 ? (
      <span className="break-all font-mono text-[11px] text-muted-foreground/70">
        {step.baseUrl}
      </span>
    ) : null}
  </div>
);

interface WizardProbePanelProps {
  probe: WizardProbeResult | null;
  pending: boolean;
  stale: boolean;
  onRetry: () => void;
}

/** 实时探测提示：延迟 / 维度 / 失败分类，超时明确提示可重试 */
const WizardProbePanel: React.FC<WizardProbePanelProps> = ({
  probe,
  pending,
  stale,
  onRetry,
}) => (
  <div className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-medium">连接测试</h3>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRetry}
        disabled={pending}
        aria-label="重新测试模型连接"
      >
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        ) : (
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        )}
        {pending ? '探测中…' : probe === null ? '测试连接' : '重新测试'}
      </Button>
    </div>

    {pending ? (
      <p className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        正在真实调用模型（chat 与 embedding 并行；首次可能十几秒）…
      </p>
    ) : null}

    {stale && probe !== null && !pending ? (
      <p className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        配置已修改，上面的结果已过期，请重新测试连接。
      </p>
    ) : null}

    {probe !== null ? (
      <div className="flex flex-col gap-2">
        <ProbeRow
          title="对话模型"
          detail={probe.chat.model.length > 0 ? probe.chat.model : '（未填写）'}
          step={probe.chat}
        />
        <ProbeRow
          title="嵌入模型"
          detail={
            probe.embed.dims !== null
              ? `${probe.embed.model} · 输出 ${String(probe.embed.dims)} 维`
              : probe.embed.model.length > 0
                ? probe.embed.model
                : '（未填写）'
          }
          step={probe.embed}
        />
        <p className="font-mono text-xs text-muted-foreground">
          对话密钥：
          {probe.keyHint.source === 'request'
            ? '本次填写'
            : probe.keyHint.source === 'saved'
              ? '已保存配置（不回显）'
              : '无'}
          {probe.keyHint.masked.length > 0 ? ` · ${probe.keyHint.masked}` : ''}
          {' · '}
          嵌入密钥：
          {(probe.embedKeyHint ?? probe.keyHint).source === 'request'
            ? '本次填写'
            : (probe.embedKeyHint ?? probe.keyHint).source === 'saved'
              ? '已保存配置（不回显）'
              : '无'}
          {(probe.embedKeyHint ?? probe.keyHint).masked.length > 0
            ? ` · ${(probe.embedKeyHint ?? probe.keyHint).masked}`
            : ''}
        </p>
      </div>
    ) : (
      <p className="text-xs leading-relaxed text-muted-foreground">
        点「测试连接」会真实调用一次 chat 与 embedding，只用于确认地址、密钥与模型名，
        不会写盘。
      </p>
    )}
  </div>
);

export default WizardProbePanel;

import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import {
  type ProbeErrorKind,
  type WizardProbeResult,
  type WizardProbeStep,
} from '@shared/setup-wizard';

const PROBE_ERROR_KIND_KEYS: Record<ProbeErrorKind, string> = {
  timeout: 'probeErrorKind.timeout',
  connect: 'probeErrorKind.connect',
  http: 'probeErrorKind.http',
  shape: 'probeErrorKind.shape',
  config: 'probeErrorKind.config',
  other: 'probeErrorKind.other',
};

interface ProbeRowProps {
  title: string;
  detail: string;
  step: WizardProbeStep | null;
}

const StepVerdict: React.FC<{ step: WizardProbeStep | null }> = ({ step }) => {
  const { t } = useTranslation('setupWizard');
  if (step === null) {
    return <span className="font-mono text-xs text-muted-foreground">{t('probe.notProbed')}</span>;
  }
  if (step.ok) {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-xs text-success">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
        {step.latencyMs !== null
          ? t('probe.latency', { ms: String(step.latencyMs) })
          : t('probe.available')}
      </span>
    );
  }
  const label: string =
    step.errorKind !== null
      ? t(PROBE_ERROR_KIND_KEYS[step.errorKind])
      : t('probe.failed');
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
          {t('probe.timeoutHint')}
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
}) => {
  const { t } = useTranslation('setupWizard');
  return (
    <div className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('probe.title')}</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          disabled={pending}
          aria-label={t('probe.retestAria')}
        >
          {pending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          )}
          {pending
            ? t('probe.probing')
            : probe === null
              ? t('probe.test')
              : t('probe.retest')}
        </Button>
      </div>

      {pending ? (
        <p className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          {t('probe.pending')}
        </p>
      ) : null}

      {stale && probe !== null && !pending ? (
        <p className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('probe.stale')}
        </p>
      ) : null}

      {probe !== null ? (
        <div className="flex flex-col gap-2">
          <ProbeRow
            title={t('probe.chatModel')}
            detail={probe.chat.model.length > 0 ? probe.chat.model : t('probe.empty')}
            step={probe.chat}
          />
          <ProbeRow
            title={t('probe.embedModel')}
            detail={
              probe.embed.dims !== null
                ? t('probe.embedDetail', {
                    model: probe.embed.model,
                    dims: String(probe.embed.dims),
                  })
                : probe.embed.model.length > 0
                  ? probe.embed.model
                  : t('probe.empty')
            }
            step={probe.embed}
          />
          <p className="font-mono text-xs text-muted-foreground">
            {t('probe.chatKeyLabel')}
            {probe.keyHint.source === 'request'
              ? t('probe.keySourceRequest')
              : probe.keyHint.source === 'saved'
                ? t('probe.keySourceSaved')
                : t('probe.keySourceNone')}
            {probe.keyHint.masked.length > 0 ? ` · ${probe.keyHint.masked}` : ''}
            {' · '}
            {t('probe.embedKeyLabel')}
            {(probe.embedKeyHint ?? probe.keyHint).source === 'request'
              ? t('probe.keySourceRequest')
              : (probe.embedKeyHint ?? probe.keyHint).source === 'saved'
                ? t('probe.keySourceSaved')
                : t('probe.keySourceNone')}
            {(probe.embedKeyHint ?? probe.keyHint).masked.length > 0
              ? ` · ${(probe.embedKeyHint ?? probe.keyHint).masked}`
              : ''}
          </p>
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t('probe.emptyHint')}
        </p>
      )}
    </div>
  );
};

export default WizardProbePanel;

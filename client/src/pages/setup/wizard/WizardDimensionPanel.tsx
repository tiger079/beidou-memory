import { useTranslation } from 'react-i18next';
import { AlertTriangle, Equal, Ruler, ShieldAlert } from 'lucide-react';
import type { WizardDimsGuidance, WizardIssue } from '@shared/setup-wizard';
import WizardCopyButton from './WizardCopyButton';

interface WizardDimensionPanelProps {
  dbDims: number | null;
  modelDims: number | null;
  match: boolean | null;
  guidance: WizardDimsGuidance | null;
  guidanceText: string | null;
  banksCount: number | null;
  needsBootstrap: boolean;
  issues: WizardIssue[];
}

const DimTile: React.FC<{ label: string; value: string; tone: string }> = ({
  label,
  value,
  tone,
}) => (
  <div className="flex flex-col gap-1 rounded-2xl border border-border bg-secondary/30 p-3">
    <span className="font-mono text-xs text-muted-foreground">{label}</span>
    <span className={`font-mono text-lg font-semibold ${tone}`}>{value}</span>
  </div>
);

/**
 * 维度分流器。
 *
 * 两条文案由服务端 `dimsGuidanceTextOf()` 单点生成，前端只负责：
 * - guidance = rebuild-volume **且 banksCount = 0** → 给可复制的重建命令；
 * - guidance = migrate → 只展示迁移说明，**绝不出现 down -v**（会丢数据）；
 * - banksCount = null → 服务端已给「先确认是否有数据」的保守文案，不加命令。
 */
const WizardDimensionPanel: React.FC<WizardDimensionPanelProps> = ({
  dbDims,
  modelDims,
  match,
  guidance,
  guidanceText,
  banksCount,
  needsBootstrap,
  issues,
}) => {
  const { t } = useTranslation('setupWizard');
  const rebuildCommand: string = t('dimension.rebuildCommand', {
    dims: String(modelDims ?? ''),
  });

  const otherIssues: WizardIssue[] = issues.filter(
    (item: WizardIssue): boolean => item.field !== 'dims',
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3" data-ai-section-type="card-stat">
        <DimTile
          label={t('dimension.dbDims')}
          value={
            dbDims === null
              ? t('common.unknown')
              : t('common.dimsValue', { dims: String(dbDims) })
          }
          tone="text-foreground"
        />
        <DimTile
          label={t('dimension.modelOutput')}
          value={
            modelDims === null
              ? t('common.notProbed')
              : t('common.dimsValue', { dims: String(modelDims) })
          }
          tone="text-foreground"
        />
        <div className="flex flex-col gap-1 rounded-2xl border border-border bg-secondary/30 p-3">
          <span className="font-mono text-xs text-muted-foreground">
            {t('dimension.consistency')}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 text-sm font-medium ${
              match === true
                ? 'text-success'
                : match === false
                  ? 'text-destructive'
                  : 'text-muted-foreground'
            }`}
          >
            {match === true ? (
              <Equal className="h-4 w-4" aria-hidden />
            ) : (
              <Ruler className="h-4 w-4" aria-hidden />
            )}
            {match === true
              ? t('dimension.matchYes')
              : match === false
                ? t('dimension.matchNo')
                : t('dimension.matchUnknown')}
          </span>
        </div>
      </div>

      {needsBootstrap ? (
        <p className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('dimension.bootstrapWarning')}
        </p>
      ) : null}

      {guidance !== null ? (
        <div className="flex flex-col gap-3 rounded-3xl border border-destructive/40 bg-destructive/5 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-destructive">
            <ShieldAlert className="h-4 w-4" aria-hidden />
            {t('dimension.mismatchHeading')}
          </div>
          <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">
            {guidanceText ?? t('dimension.mismatchFallback')}
          </p>
          {guidance === 'rebuild-volume' && banksCount === 0 ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground">
                  {t('dimension.copyCommandHint')}
                </span>
                <WizardCopyButton text={rebuildCommand} label={t('common.copyCommand')} />
              </div>
              <pre className="overflow-x-auto whitespace-pre font-mono text-xs leading-relaxed text-foreground/90">
                {rebuildCommand}
              </pre>
            </div>
          ) : null}
          {guidance === 'rebuild-volume' && banksCount === null ? (
            <p className="font-mono text-xs text-muted-foreground">
              {t('dimension.banksUnknown')}
            </p>
          ) : null}
          {guidance === 'migrate' ? (
            <p className="font-mono text-xs text-muted-foreground">
              {t('dimension.banksCount', { banks: String(banksCount ?? 0) })}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {match === true
            ? t('dimension.matchYesNote')
            : match === null
              ? t('dimension.matchUnknownNote')
              : t('dimension.matchNoNote')}
        </p>
      )}

      {otherIssues.length > 0 ? (
        <ul className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-3">
          {otherIssues.map((issue: WizardIssue, index: number) => (
            <li
              key={`${issue.field}-${issue.code}-${String(index)}`}
              className={`text-xs leading-relaxed ${
                issue.level === 'error' ? 'text-destructive' : 'text-warning'
              }`}
            >
              · {issue.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

export default WizardDimensionPanel;

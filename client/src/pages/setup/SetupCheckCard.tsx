import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type {
  SetupCheckGroup,
  SetupCheckStatus,
  SetupFinding,
  SetupFixActionInfo,
} from '@client/src/api/deploy-health/types';
import { Button } from '@client/src/components/ui/button';
import { cn } from '@client/src/lib/utils';
import { STATUS_META } from './status-meta';

export interface GroupChange {
  before: SetupCheckStatus;
  after: SetupCheckStatus;
  headlineBefore: string;
  headlineAfter: string;
}

interface SetupCheckCardProps {
  group: SetupCheckGroup;
  index: number;
  actions: SetupFixActionInfo[];
  onFix: (action: SetupFixActionInfo) => void;
  busy: boolean;
  /** 刚结束的修复任务里本组状态发生了变化：卡片高亮 + 显示「修复前 → 修复后」 */
  change: GroupChange | null;
}

/** 动作清单里查不到时退化显示 id，不让页面崩。 */
function resolveAction(
  id: string,
  actions: SetupFixActionInfo[],
  fallbackDescription: string,
): SetupFixActionInfo {
  const known = actions.find((action: SetupFixActionInfo) => action.id === id);
  if (known !== undefined) return known;
  return {
    id,
    label: id,
    description: fallbackDescription,
    destructive: false,
    writeLocking: false,
    longRunning: false,
    relatedChecks: [],
  };
}

/** detail 是各收集器自定的结构化数据，只做只读展示，不做业务解释 */
function formatDetailValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    const text: string = JSON.stringify(value);
    return text.length > 400 ? `${text.slice(0, 400)}…` : text;
  } catch {
    return String(value);
  }
}

const SEVERITY_DOT: Record<SetupFinding['severity'], string> = {
  fail: 'bg-destructive',
  warn: 'bg-amber-400',
  info: 'bg-muted-foreground',
};

const SetupCheckCard: React.FC<SetupCheckCardProps> = ({
  group,
  index,
  actions,
  onFix,
  busy,
  change,
}) => {
  const { t } = useTranslation('system');
  const [open, setOpen] = useState<boolean>(false);
  const detailId: string = useId();
  const meta = STATUS_META[group.status];
  const fixActions: SetupFixActionInfo[] = group.fixActions.map((id: string) =>
    resolveAction(
      id,
      actions,
      t('setupHealth.card.unknownAction', { id }),
    ),
  );
  const detailEntries: [string, unknown][] = Object.entries(group.detail ?? {})
    .filter(([key, value]) => key !== 'note' && value !== undefined)
    .map(([key, value]) => [key, value]);
  const expandable: boolean =
    group.findings.length > 0 || detailEntries.length > 0;

  return (
    <section
      className={cn(
        'flex flex-col gap-3 rounded-3xl border bg-card p-5',
        change !== null
          ? 'border-emerald-500/40 ring-1 ring-emerald-500/20'
          : 'border-border',
      )}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {String(index + 1).padStart(2, '0')} / CHECK
          </span>
          <h3 className="truncate text-base font-medium">{group.title}</h3>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs font-semibold ${meta.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden />
          {t(meta.labelKey)}
        </span>
      </header>

      <p className="break-words text-sm leading-relaxed text-muted-foreground">
        {group.headline}
      </p>

      {change !== null && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 font-mono text-xs">
          <span className="text-muted-foreground">{t('setupHealth.card.before')}</span>
          <span className={STATUS_META[change.before].badge}>
            {t(STATUS_META[change.before].labelKey)}
          </span>
          <span className="text-muted-foreground">→</span>
          <span className={STATUS_META[change.after].badge}>
            {t(STATUS_META[change.after].labelKey)}
          </span>
        </p>
      )}

      {expandable && (
        <div className="flex flex-col gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-fit px-0 text-muted-foreground hover:bg-transparent"
            aria-expanded={open}
            aria-controls={detailId}
            onClick={() => setOpen((previous: boolean) => !previous)}
          >
            {open ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            )}
            {open
              ? t('setupHealth.card.collapse')
              : t('setupHealth.card.expand', { num: group.findings.length })}
          </Button>

          {open && (
            <div id={detailId} className="flex flex-col gap-3">
              {group.findings.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {group.findings.map((finding: SetupFinding) => (
                    <li
                      key={`${finding.code}-${finding.message}`}
                      className="flex items-start gap-2 break-words text-sm leading-relaxed text-muted-foreground"
                    >
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_DOT[finding.severity]}`}
                        aria-hidden
                      />
                      <span>
                        <span className="mr-1 font-mono text-xs text-foreground/70">
                          {finding.code}
                        </span>
                        {finding.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {detailEntries.length > 0 && (
                <dl className="flex flex-col gap-1.5 rounded-2xl border border-border/60 p-3">
                  {detailEntries.map(([key, value]: [string, unknown]) => (
                    <div key={key} className="flex flex-wrap items-baseline gap-2">
                      <dt className="font-mono text-xs text-muted-foreground">
                        {key}
                      </dt>
                      <dd className="min-w-0 break-all font-mono text-xs text-foreground/80">
                        {formatDetailValue(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )}
        </div>
      )}

      {fixActions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {fixActions.map((action: SetupFixActionInfo) => (
            <div key={action.id} className="flex items-center gap-1.5">
              <Button
                variant={action.destructive ? 'destructive' : 'outline'}
                size="sm"
                title={action.description}
                aria-label={t('setupHealth.card.actionAria', {
                  label: action.label,
                  group: group.title,
                })}
                disabled={busy}
                onClick={() => onFix(action)}
              >
                {action.label}
              </Button>
              {action.destructive && (
                <span className="font-mono text-xs text-destructive">
                  {t('setupHealth.card.needsConfirm')}
                </span>
              )}
              {action.longRunning && (
                <span className="font-mono text-xs text-muted-foreground">
                  {t('setupHealth.card.minutes')}
                </span>
              )}
              {action.writeLocking && (
                <span className="font-mono text-xs text-muted-foreground">
                  {t('setupHealth.card.writeLocking')}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default SetupCheckCard;

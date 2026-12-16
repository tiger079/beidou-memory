import type { ConsolidationRun, RetainAudit } from '@shared/api.interface';
import { useTranslation } from 'react-i18next';
import AuditStatusBadge from '@client/src/components/memory/AuditStatusBadge';
import { formatDateTime } from '@client/src/utils/format';

interface RecentAuditsProps {
  audits: RetainAudit[];
  /** bankId → 展示名（全局视角需要；单库视角可不传） */
  bankNameOf?: (bankId: string) => string;
}

const RecentAudits = ({ audits, bankNameOf }: RecentAuditsProps) => {
  const { t } = useTranslation('overview');
  return (
  <div className="flex flex-col gap-4">
    <h2 className="text-sm font-medium">{t('recentWrites')}</h2>
    {audits.length === 0 ? (
      <p className="text-sm text-muted-foreground">{t('noWrites')}</p>
    ) : (
      <ul className="flex flex-col gap-3">
        {audits.map((audit) => (
          <li
            key={audit.id}
            className="flex flex-col gap-1.5 rounded-2xl border px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <AuditStatusBadge status={audit.status} />
              <span className="min-w-0 flex-1 truncate text-sm" title={audit.source}>
                {audit.source}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
              {bankNameOf && <span>{bankNameOf(audit.bankId)}</span>}
              <span>{formatDateTime(audit.createdAt)}</span>
            </div>
          </li>
        ))}
      </ul>
    )}
  </div>
  );
};

interface RecentRunsProps {
  runs: ConsolidationRun[];
  bankNameOf?: (bankId: string) => string;
}

const RecentRuns = ({ runs, bankNameOf }: RecentRunsProps) => {
  const { t } = useTranslation('overview');
  return (
  <div className="flex flex-col gap-4">
    <h2 className="text-sm font-medium">{t('recentRuns')}</h2>
    {runs.length === 0 ? (
      <p className="text-sm text-muted-foreground">{t('noRuns')}</p>
    ) : (
      <ul className="flex flex-col gap-3">
        {runs.map((run) => (
          <li key={run.id} className="flex flex-col gap-1.5 rounded-2xl border px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
              <span>{t('runCandidates', { count: run.candidates })}</span>
              <span className="text-primary">{t('runMerged', { count: run.merged })}</span>
              <span>{t('runInvalidated', { count: run.invalidated })}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
              {bankNameOf && <span>{bankNameOf(run.bankId)}</span>}
              <span>{formatDateTime(run.createdAt)}</span>
            </div>
          </li>
        ))}
      </ul>
    )}
  </div>
  );
};

export { RecentAudits, RecentRuns };

import { useTranslation } from 'react-i18next';
import type { EntityMergeImpact } from '@shared/api.interface';

interface MergeImpactSummaryProps {
  impact: EntityMergeImpact | null;
}

const STAT_ITEMS: { key: keyof EntityMergeImpact; labelKey: string }[] = [
  { key: 'entitiesToDelete', labelKey: 'impact.entitiesToDelete' },
  { key: 'relationsToRewrite', labelKey: 'impact.relationsToRewrite' },
  { key: 'relationsToDedup', labelKey: 'impact.relationsToDedup' },
  { key: 'memoriesToRetag', labelKey: 'impact.memoriesToRetag' },
];

const MergeImpactSummary = ({ impact }: MergeImpactSummaryProps) => {
  const { t } = useTranslation('entityMerge');

  return (
    <div className="rounded-2xl border bg-muted/20 p-4">
      <p className="mb-3 font-mono text-xs font-semibold text-muted-foreground">
        {t('impact.title')}
      </p>
      {impact === null ? (
        <p className="text-sm text-muted-foreground">{t('impact.empty')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STAT_ITEMS.map((item: { key: keyof EntityMergeImpact; labelKey: string }) => (
            <div key={item.key} className="flex flex-col gap-1">
              <span className="font-mono text-xs text-muted-foreground">
                {t(item.labelKey)}
              </span>
              <span className="font-mono text-xl text-primary">{impact[item.key]}</span>
            </div>
          ))}
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs text-muted-foreground">
              {t('impact.aliasesAfter')}
            </span>
            <span className="font-mono text-xl text-primary">{impact.aliasesAfter}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default MergeImpactSummary;

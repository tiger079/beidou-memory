import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  type EntityMergePreviewCluster,
  type EntityMergeRisk,
} from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Checkbox } from '@client/src/components/ui/checkbox';
import MergeEvidencePanel from './MergeEvidencePanel';
import { tierBadgeClass } from './cluster-utils';

interface MergeClusterRowProps {
  bankId: string;
  cluster: EntityMergePreviewCluster;
  selected: boolean;
  onToggleSelected: (canonical: string, checked: boolean) => void;
  onDismiss: (cluster: EntityMergePreviewCluster) => void;
  onDetailLoaded: (detail: EntityMergePreviewCluster) => void;
}

const MergeClusterRow = ({
  bankId,
  cluster,
  selected,
  onToggleSelected,
  onDismiss,
  onDetailLoaded,
}: MergeClusterRowProps) => {
  const { t } = useTranslation('entityMerge');
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-3xl border bg-card p-4">
      <div className="flex flex-wrap items-start gap-3">
        <Checkbox
          className="mt-1"
          checked={selected}
          onCheckedChange={(checked: boolean | 'indeterminate') =>
            onToggleSelected(cluster.canonical, checked === true)
          }
          aria-label={t('cluster.selectAria', { name: cluster.canonical })}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium break-words">{cluster.canonical}</span>
            <span aria-hidden className="text-muted-foreground">
              →
            </span>
            <span className="font-mono text-xs break-words text-muted-foreground">
              {cluster.variants.join(' / ')}
            </span>
            <Badge variant="outline" className={tierBadgeClass(cluster.tier)}>
              {t(`tier.${cluster.tier}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cluster.risks.map((risk: EntityMergeRisk) => (
              <Badge
                key={risk}
                variant="outline"
                className="font-mono text-xs text-muted-foreground"
              >
                {t(`risk.${risk}`)}
              </Badge>
            ))}
            <span className="font-mono text-xs text-primary">
              {t('cluster.affectedRows', { count: cluster.affectedRows })}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            aria-label={
              expanded
                ? t('cluster.collapseAria', { name: cluster.canonical })
                : t('cluster.expandAria', { name: cluster.canonical })
            }
            aria-expanded={expanded}
            onClick={() => setExpanded((prev: boolean) => !prev)}
          >
            {expanded ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
            {t('cluster.evidence')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => onDismiss(cluster)}>
            {t('notSame')}
          </Button>
        </div>
      </div>
      {expanded && (
        <div className="mt-4">
          <MergeEvidencePanel
            bankId={bankId}
            canonical={cluster.canonical}
            variants={cluster.variants}
            onDetailLoaded={onDetailLoaded}
          />
        </div>
      )}
    </div>
  );
};

export default MergeClusterRow;

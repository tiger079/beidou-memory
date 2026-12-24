import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TriangleAlert } from 'lucide-react';
import type {
  EntityMergeImpact,
  EntityMergePreviewCluster,
} from '@shared/api.interface';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';
import { Checkbox } from '@client/src/components/ui/checkbox';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import MergeImpactSummary from './MergeImpactSummary';
import { sumImpact } from './cluster-utils';

interface MergeConfirmDialogProps {
  open: boolean;
  clusters: EntityMergePreviewCluster[];
  details: Record<string, EntityMergePreviewCluster>;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
}

const MergeConfirmDialog = ({
  open,
  clusters,
  details,
  pending,
  onOpenChange,
  onConfirm,
}: MergeConfirmDialogProps) => {
  const { t } = useTranslation('entityMerge');
  const [reason, setReason] = useState('');
  const [ackUnverified, setAckUnverified] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setAckUnverified(false);
    }
  }, [open]);

  const resolved: EntityMergePreviewCluster[] = useMemo(
    () =>
      clusters.map(
        (cluster: EntityMergePreviewCluster) =>
          details[cluster.canonical] ?? cluster,
      ),
    [clusters, details],
  );
  const verified: EntityMergePreviewCluster[] = useMemo(
    () => resolved.filter((cluster: EntityMergePreviewCluster) => Boolean(cluster.impact)),
    [resolved],
  );
  const impact: EntityMergeImpact = useMemo(() => sumImpact(verified), [verified]);
  const unverifiedCount: number = resolved.length - verified.length;
  const blocked: boolean = unverifiedCount > 0 && !ackUnverified;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <TriangleAlert className="h-4 w-4 text-destructive" aria-hidden />
            {t('confirm.title', { count: resolved.length })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('confirm.description')}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex flex-col gap-2">
          <p className="font-mono text-xs text-muted-foreground">{t('confirm.listTitle')}</p>
          {resolved.map((cluster: EntityMergePreviewCluster) => (
            <p
              key={cluster.canonical}
              className="font-mono text-xs break-words text-foreground/90"
            >
              {cluster.canonical} ← {cluster.variants.join(' / ')}
            </p>
          ))}
        </div>

        <MergeImpactSummary impact={impact} />

        {unverifiedCount > 0 && (
          <div className="flex flex-col gap-2 rounded-2xl border border-amber-500/40 p-4">
            <p className="text-sm text-amber-400">
              {t('confirm.unverified', { count: unverifiedCount })}
            </p>
            <div className="flex items-center gap-2">
              <Checkbox
                id="entity-merge-ack-unverified"
                checked={ackUnverified}
                onCheckedChange={(checked: boolean | 'indeterminate') =>
                  setAckUnverified(checked === true)
                }
                aria-label={t('confirm.ackAria')}
              />
              <Label htmlFor="entity-merge-ack-unverified" className="text-sm">
                {t('confirm.ackLabel', { count: unverifiedCount })}
              </Label>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entity-merge-reason">{t('confirm.reasonLabel')}</Label>
          <Input
            id="entity-merge-reason"
            placeholder={t('confirm.reasonPlaceholder')}
            value={reason}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setReason(event.target.value)
            }
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t('common:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending || blocked}
            onClick={() => onConfirm(reason.trim())}
          >
            {pending ? t('confirm.merging') : t('confirm.submit')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default MergeConfirmDialog;

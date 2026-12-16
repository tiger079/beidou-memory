import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntityMergePreviewCluster } from '@shared/api.interface';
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
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';

interface DismissClusterDialogProps {
  open: boolean;
  clusters: EntityMergePreviewCluster[];
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (reason: string) => void;
}

const DismissClusterDialog = ({
  open,
  clusters,
  pending,
  onOpenChange,
  onSubmit,
}: DismissClusterDialogProps) => {
  const { t } = useTranslation('entityMerge');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{t('dismiss.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('dismiss.description')}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex flex-col gap-1">
          <p className="font-mono text-xs text-muted-foreground">
            {t('dismiss.count', { count: clusters.length })}
          </p>
          {clusters.slice(0, 8).map((cluster: EntityMergePreviewCluster) => (
            <p
              key={cluster.canonical}
              className="font-mono text-xs break-words text-foreground/90"
            >
              {cluster.canonical} ← {cluster.variants.join(' / ')}
            </p>
          ))}
          {clusters.length > 8 && (
            <p className="font-mono text-xs text-muted-foreground">
              {t('dismiss.more', { count: clusters.length - 8 })}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entity-merge-dismiss-reason">{t('dismiss.reasonLabel')}</Label>
          <Input
            id="entity-merge-dismiss-reason"
            placeholder={t('dismiss.reasonPlaceholder')}
            value={reason}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setReason(event.target.value)
            }
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t('common:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={() => onSubmit(reason.trim())}
          >
            {pending ? t('dismiss.submitting') : t('dismiss.submit')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DismissClusterDialog;

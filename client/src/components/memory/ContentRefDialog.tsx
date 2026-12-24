import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import type { ContentRefFulltext } from '@shared/api.interface';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { getContentRefFulltext } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';

interface ContentRefDialogProps {
  bankId: string;
  refId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ContentRefDialog = ({ bankId, refId, open, onOpenChange }: ContentRefDialogProps) => {
  const { t } = useTranslation('memories');
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<ContentRefFulltext>({
    queryKey: ['memory', 'content-ref', bankId, refId],
    enabled: open && Boolean(refId) && Boolean(bankId),
    queryFn: async (): Promise<ContentRefFulltext> => {
      try {
        return await getContentRefFulltext(refId ?? '', bankId);
      } catch (err) {
        logger.error('加载降级原文失败', err);
        throw err;
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('refTitle')}</DialogTitle>
          <DialogDescription>
            {t('refDescription')}
            {data &&
              t('refSize', {
                chars: data.charCount.toLocaleString(),
                tokens: data.tokenEstimate.toLocaleString(),
              })}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : isError ? (
          <div className="flex flex-col items-start gap-2 py-6">
            <p className="text-sm text-destructive">
              {getErrorMessage(error, t('refLoadFailed'))}
            </p>
            <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
              {t('common:retry')}
            </Button>
          </div>
        ) : data ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-muted-foreground">
              <span>{t('refMeta.type', { value: data.refType })}</span>
              <span>{t('refMeta.source', { value: data.source ?? '-' })}</span>
              <span>{dayjs(data.createdAt).format('YYYY-MM-DD HH:mm')}</span>
            </div>
            <div className="max-h-[60vh] overflow-y-auto rounded-2xl border bg-muted/30 p-4">
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                {data.fulltext}
              </p>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default ContentRefDialog;

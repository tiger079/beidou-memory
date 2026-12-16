import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import type { RetryDegradedResult } from '@shared/api.interface';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@client/src/components/ui/alert-dialog';
import { retryDegraded } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';

interface DegradedRetryPanelProps {
  bankId: string;
  /** 重试成功后回调，由页面刷新审计列表 */
  onRetried: () => void;
}

const DegradedRetryPanel = ({ bankId, onRetried }: DegradedRetryPanelProps) => {
  const { t } = useTranslation('audit');
  const queryClient = useQueryClient();
  const [result, setResult] = useState<RetryDegradedResult | null>(null);

  const mutation = useMutation({
    mutationFn: (): Promise<RetryDegradedResult> => retryDegraded(bankId),
    retry: false,
    onSuccess: (res: RetryDegradedResult) => {
      setResult(res);
      if (res.processed) {
        toast.success(t('degradedRetry.retried', { remaining: res.remaining }));
      } else {
        toast.info(t('degradedRetry.noneToast'));
      }
      onRetried();
      void queryClient.invalidateQueries({ queryKey: ['memory'] });
    },
    onError: (err: unknown) => {
      logger.error('降级记录重试失败', err);
      toast.error(getErrorMessage(err, t('degradedRetry.failed')));
    },
  });

  return (
    <div className="flex flex-col gap-3 rounded-3xl border p-6">
      <span className="text-base font-medium">{t('degradedRetry.title')}</span>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {t('degradedRetry.description')}
        </p>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="sm" disabled={mutation.isPending || !bankId}>
              <RefreshCw aria-hidden className={mutation.isPending ? 'animate-spin' : ''} />
              {mutation.isPending ? t('degradedRetry.pending') : t('degradedRetry.action')}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('degradedRetry.confirmTitle')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('degradedRetry.confirmDescription')}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
              <AlertDialogAction onClick={() => mutation.mutate()}>
                {t('degradedRetry.confirmAction')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {result && (
        <div className="rounded-2xl border bg-muted/30 p-4">
          {result.processed ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-muted-foreground">
                  {t('degradedRetry.source', { source: result.processed.source })}
                </span>
                <Badge
                  variant="outline"
                  className={
                    result.stillDegraded
                      ? 'border-transparent bg-amber-500/15 font-mono text-[11px] text-amber-400'
                      : 'border-transparent bg-emerald-500/15 font-mono text-[11px] text-emerald-400'
                  }
                >
                  {result.stillDegraded ? t('degradedRetry.stillDegraded') : t('degradedRetry.extracted')}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  {t('degradedRetry.remaining', { count: result.remaining })}
                </span>
              </div>
              <div className="flex flex-wrap gap-4 font-mono text-xs">
                <span>{t('degradedRetry.chunkCount', { count: result.processed.chunkCount })}</span>
                <span>{t('degradedRetry.skippedChunks', { count: result.processed.skippedChunks })}</span>
                <span className="text-primary">
                  {t('degradedRetry.facts', { count: result.processed.facts })}
                </span>
                <span className="text-primary">
                  {t('degradedRetry.experiences', { count: result.processed.experiences })}
                </span>
                <span>{t('degradedRetry.entities', { count: result.processed.entities })}</span>
                <span>{t('degradedRetry.relations', { count: result.processed.relations })}</span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {result.remaining > 0
                ? t('degradedRetry.noneQueued', { count: result.remaining })
                : t('degradedRetry.none')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default DegradedRetryPanel;

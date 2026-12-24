import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Eye, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type {
  ExtractPreviewFact,
  ExtractPreviewResult,
} from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { extractPreview } from '@client/src/api/memory/console';
import { logger } from '@client/src/platform/logger';
import { getErrorMessage } from '@client/src/utils/api-error';

interface ExtractPreviewDialogProps {
  bankId: string;
  content: string;
  disabled: boolean;
}

const ExtractPreviewDialog: React.FC<ExtractPreviewDialogProps> = ({
  bankId,
  content,
  disabled,
}) => {
  const { t } = useTranslation('documents');
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ExtractPreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const previewMutation = useMutation<ExtractPreviewResult, unknown, void>({
    mutationFn: () => extractPreview(bankId, content),
    retry: false,
    onSuccess: (data: ExtractPreviewResult) => {
      setResult(data);
    },
    onError: (err) => {
      logger.error('提取预览失败', err);
      setError(getErrorMessage(err, t('preview.failed')));
    },
  });

  const handleOpen = (): void => {
    setOpen(true);
    setResult(null);
    setError(null);
    previewMutation.mutate();
  };

  const pending = previewMutation.isPending;

  /** 发生时间行：单点 / 区间 / 未知起点三种形态各自一整句，避免拼接翻译片段 */
  const occurredLabelOf = (fact: ExtractPreviewFact): string => {
    const start: string | null =
      fact.occurredAt !== null ? fact.occurredAt.slice(0, 10) : null;
    const end: string | null =
      fact.occurredEnd !== null ? fact.occurredEnd.slice(0, 10) : null;
    if (start !== null) {
      return end !== null
        ? t('preview.occurredRange', { start, end })
        : t('preview.occurredOnly', { date: start });
    }
    return end !== null
      ? t('preview.occurredUnknownRange', { end })
      : t('preview.occurredUnknown');
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={handleOpen}
        disabled={disabled || pending}
        aria-label={t('preview.buttonAria')}
      >
        {pending ? (
          <Loader2 className="animate-spin" aria-hidden />
        ) : (
          <Eye aria-hidden />
        )}
        {t('preview.button')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next: boolean) => {
          setOpen(next);
          if (!next) toast.dismiss();
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('preview.title')}</DialogTitle>
            <DialogDescription>{t('preview.description')}</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-[60vh] flex-col gap-4 overflow-auto">
            {pending && (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            )}
            {error !== null && !pending && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {result !== null && !pending && (
              <>
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                  <Badge variant="secondary">
                    {t('preview.chunks', { count: result.chunks })}
                  </Badge>
                  <Badge variant="secondary">
                    {t('preview.facts', { count: result.facts.length })}
                  </Badge>
                  <Badge variant="secondary">
                    {t('preview.experiences', { count: result.experiences.length })}
                  </Badge>
                  <Badge variant="secondary">
                    {t('preview.entities', { count: result.entities.length })}
                  </Badge>
                  <Badge variant="secondary">
                    {t('preview.relations', { count: result.relations.length })}
                  </Badge>
                  {result.degradedChunks > 0 && (
                    <Badge variant="destructive">
                      {t('preview.degraded', { count: result.degradedChunks })}
                    </Badge>
                  )}
                  <span>
                    {t('preview.duration', {
                      seconds: (result.durationMs / 1000).toFixed(1),
                    })}
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('preview.factsHeading')}
                  </span>
                  {result.facts.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('preview.noFacts')}</p>
                  ) : (
                    result.facts.map((fact: ExtractPreviewFact, i: number) => (
                      <div
                        key={i}
                        className="flex flex-col gap-1 rounded-xl border bg-background/40 px-3 py-2"
                      >
                        <p className="text-sm break-words">{fact.content}</p>
                        <div className="flex flex-wrap gap-2 font-mono text-xs text-muted-foreground">
                          {(fact.occurredAt !== null || fact.occurredEnd !== null) && (
                            <span>{occurredLabelOf(fact)}</span>
                          )}
                          {fact.entities.length > 0 && (
                            <span>
                              {t('preview.entitiesInline', {
                                list: fact.entities.join(t('preview.listSeparator')),
                              })}
                            </span>
                          )}
                          {fact.causedBy.length > 0 && (
                            <span>
                              {t('preview.causedByInline', {
                                list: fact.causedBy.join(t('preview.clauseSeparator')),
                              })}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                {result.experiences.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t('preview.experiencesHeading')}
                    </span>
                    {result.experiences.map((exp: string, i: number) => (
                      <p
                        key={i}
                        className="rounded-xl border bg-background/40 px-3 py-2 text-sm break-words"
                      >
                        {exp}
                      </p>
                    ))}
                  </div>
                )}
                {result.relations.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t('preview.relationsHeading')}
                    </span>
                    {result.relations.map(
                      (rel: { src: string; dst: string; relation: string }, i: number) => (
                        <p key={i} className="font-mono text-xs break-words">
                          {rel.src} —[{rel.relation}]→ {rel.dst}
                        </p>
                      ),
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ExtractPreviewDialog;

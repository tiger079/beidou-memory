import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import type { MentalModel, MentalModelHistoryEntry } from '@shared/api.interface';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Markdown } from '@client/src/components/ui/markdown';

interface MentalModelHistoryDialogProps {
  model: MentalModel | null;
  onOpenChange: (open: boolean) => void;
}

const formatTime = (value: string | null, emptyText: string): string =>
  value === null ? emptyText : dayjs(value).format('YYYY-MM-DD HH:mm');

const MentalModelHistoryDialog = ({ model, onOpenChange }: MentalModelHistoryDialogProps) => {
  const { t } = useTranslation('mentalModels');
  const notRecorded: string = t('history.notRecorded');

  return (
    <Dialog open={model !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('history.title')}</DialogTitle>
          <DialogDescription className="break-words">{model?.question ?? ''}</DialogDescription>
        </DialogHeader>
        {model !== null &&
          (model.history.length === 0 ? (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t('history.empty')}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {model.history.map((entry: MentalModelHistoryEntry, index: number) => (
                <div
                  key={`${entry.capturedAt}-${index}`}
                  className="flex flex-col gap-2 rounded-xl border bg-background/40 p-4"
                >
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                    <span className="text-foreground">
                      {t('history.version', { index: model.history.length - index })}
                    </span>
                    <span>
                      {t('history.generatedAt', {
                        time: formatTime(entry.refreshedAt, notRecorded),
                      })}
                    </span>
                    <span>
                      {t('history.capturedAt', {
                        time: formatTime(entry.capturedAt, notRecorded),
                      })}
                    </span>
                  </div>
                  {entry.answer === '' ? (
                    <p className="text-sm text-muted-foreground">{t('history.emptyAnswer')}</p>
                  ) : (
                    <div className="text-sm">
                      <Markdown>{entry.answer}</Markdown>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
      </DialogContent>
    </Dialog>
  );
};

export default MentalModelHistoryDialog;

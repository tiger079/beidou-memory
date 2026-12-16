import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { FileJson, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { logger } from '@client/src/platform/logger';
import type { BankExportCounts, BankExportResponse } from '@shared/api.interface';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { importBank } from '@client/src/api/memory/banks';
import { getErrorMessage } from '@client/src/utils/api-error';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';

/** 20MB 上限：真实导出体量为 MB 级，再大必然主线程解析假死 */
const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** 与服务端整库导入的单次条目上限保持一致 */
const IMPORT_ENTRY_LIMIT = 100000;

function totalEntries(counts: BankExportCounts): number {
  return (
    counts.worldFacts +
    counts.experiences +
    counts.observations +
    counts.mentalModels +
    counts.entities +
    counts.relations +
    counts.skillCards +
    counts.skillEvents +
    counts.contentRefs
  );
}

interface ParsedFile {
  fileName: string;
  data: BankExportResponse;
}

function parseExportFile(
  text: string,
  fileName: string,
  t: TFunction<'profile'>,
): ParsedFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(t('importDialog.parseInvalidJson'));
  }
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    !('bank' in parsed) ||
    (parsed as { bank: unknown }).bank === null ||
    typeof (parsed as { bank: unknown }).bank !== 'object'
  ) {
    throw new Error(t('importDialog.parseMissingBank'));
  }
  const data = parsed as BankExportResponse;
  if (typeof data.bank?.id !== 'string' || data.bank.id === '') {
    throw new Error(t('importDialog.parseMissingBankId'));
  }
  return { fileName, data };
}

interface ImportMemoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (bankId: string, bankName: string) => void;
}

const ImportMemoryDialog = ({
  open,
  onOpenChange,
  onImported,
}: ImportMemoryDialogProps) => {
  const { t } = useTranslation('profile');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [newName, setNewName] = useState('');
  const [importing, setImporting] = useState(false);
  const [parsing, setParsing] = useState(false);

  const reset = (): void => {
    setParsed(null);
    setNewName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleOpenChange = (next: boolean): void => {
    if (!next && !importing && !parsing) reset();
    onOpenChange(next);
  };

  const handleFile = async (file: File): Promise<void> => {
    if (file.size > MAX_FILE_BYTES) {
      toast.error(t('importDialog.fileTooLarge'));
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setParsing(true);
    try {
      const text = await file.text();
      const result = parseExportFile(text, file.name, t);
      const entryCount = totalEntries(result.data.counts);
      if (entryCount > IMPORT_ENTRY_LIMIT) {
        setParsed(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        toast.error(
          t('importDialog.entriesExceeded', { count: entryCount, limit: IMPORT_ENTRY_LIMIT }),
        );
        return;
      }
      setParsed(result);
      setNewName(result.data.bank.name ?? '');
    } catch (err) {
      setParsed(null);
      toast.error(getErrorMessage(err, t('importDialog.parseFailed')));
    } finally {
      setParsing(false);
    }
  };

  const handleImport = async (): Promise<void> => {
    if (!parsed) {
      toast.error(t('importDialog.noFile'));
      return;
    }
    const name = newName.trim();
    if (name === '') {
      toast.error(t('importDialog.nameRequired'));
      return;
    }
    setImporting(true);
    try {
      const result = await importBank({ name, data: parsed.data });
      toast.success(
        t('importDialog.success', {
          name: result.bank.name,
          facts: result.imported.worldFacts,
          experiences: result.imported.experiences,
          observations: result.imported.observations,
          entities: result.imported.entities,
          skillCards: result.imported.skillCards,
        }),
      );
      reset();
      onOpenChange(false);
      onImported(result.bank.id, result.bank.name);
    } catch (err) {
      logger.error('导入记忆失败', err);
      toast.error(getErrorMessage(err, t('importDialog.failed')));
    } finally {
      setImporting(false);
    }
  };

  const counts = parsed?.data.counts;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('importDialog.title')}</DialogTitle>
          <DialogDescription>{t('importDialog.description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label={t('importDialog.chooseFileAria')}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              const file = e.target.files?.[0];
              if (file && !parsing) void handleFile(file);
            }}
          />
          <Button
            variant="outline"
            className="justify-start"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing || parsing}
          >
            {parsing ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <FileJson aria-hidden />
            )}
            {parsing
              ? t('importDialog.parsing')
              : parsed
                ? parsed.fileName
                : t('importDialog.chooseFile')}
          </Button>
          <p className="font-mono text-xs text-muted-foreground">
            {t('importDialog.limits', { limit: IMPORT_ENTRY_LIMIT })}
          </p>

          {parsing && (
            <div
              className="flex flex-col gap-2 rounded-lg border p-3"
              aria-live="polite"
              aria-busy="true"
            >
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          )}

          {parsed && counts && (
            <div className="rounded-lg border p-3 font-mono text-xs text-muted-foreground">
              {t('importDialog.source', { name: parsed.data.bank.name })}
              <br />
              {t('importDialog.countsMemories', {
                facts: counts.worldFacts,
                experiences: counts.experiences,
                observations: counts.observations,
                models: counts.mentalModels,
              })}
              <br />
              {t('importDialog.countsGraph', {
                entities: counts.entities,
                relations: counts.relations,
                skillCards: counts.skillCards,
              })}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="import-bank-name">{t('importDialog.newNameLabel')}</Label>
            <Input
              id="import-bank-name"
              value={newName}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setNewName(e.target.value)
              }
              placeholder={t('importDialog.newNamePlaceholder')}
              maxLength={100}
              disabled={importing}
            />
          </div>

          <p className="text-xs text-muted-foreground">{t('importDialog.note')}</p>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={importing}
          >
            {t('common:cancel')}
          </Button>
          <Button
            onClick={() => void handleImport()}
            disabled={importing || parsing || !parsed}
          >
            <Upload aria-hidden />
            {importing ? t('importDialog.importing') : t('importDialog.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ImportMemoryDialog;

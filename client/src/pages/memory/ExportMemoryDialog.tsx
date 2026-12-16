import { useState } from 'react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { logger } from '@client/src/platform/logger';
import type { BankExportSection, MemoryBank } from '@shared/api.interface';
import { BANK_EXPORT_SECTIONS } from '@shared/api.interface';
import { getBankExport } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { Button } from '@client/src/components/ui/button';
import { Checkbox } from '@client/src/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Label } from '@client/src/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@client/src/components/ui/radio-group';
import { buildExportMarkdown } from './export-markdown';

type ExportFormat = 'json' | 'markdown';

interface SectionOption {
  key: BankExportSection;
}

const SECTION_OPTIONS: SectionOption[] = [
  { key: 'networks' },
  { key: 'graph' },
  { key: 'skills' },
  { key: 'profile' },
];

function downloadText(fileName: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

interface ExportMemoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bank: MemoryBank | null;
}

const ExportMemoryDialog = ({
  open,
  onOpenChange,
  bank,
}: ExportMemoryDialogProps) => {
  const { t } = useTranslation('profile');
  const [checked, setChecked] = useState<BankExportSection[]>([
    ...BANK_EXPORT_SECTIONS,
  ]);
  const [format, setFormat] = useState<ExportFormat>('json');
  const [exporting, setExporting] = useState(false);

  const toggleSection = (key: BankExportSection, on: boolean): void => {
    setChecked((prev: BankExportSection[]) =>
      on ? [...prev, key] : prev.filter((item: BankExportSection) => item !== key),
    );
  };

  const handleExport = async (): Promise<void> => {
    if (!bank) return;
    if (checked.length === 0) {
      toast.error(t('exportDialog.noSection'));
      return;
    }
    setExporting(true);
    try {
      const data = await getBankExport({ bankId: bank.id, sections: checked });
      const stamp = dayjs().format('YYYYMMDD_HHmm');
      const fileBase = `${t('exportDialog.fileBase')}_${bank.name}_${stamp}`;
      if (format === 'json') {
        downloadText(
          `${fileBase}.json`,
          JSON.stringify(data, null, 2),
          'application/json;charset=utf-8',
        );
      } else {
        downloadText(
          `${fileBase}.md`,
          buildExportMarkdown(data),
          'text/markdown;charset=utf-8',
        );
      }
      toast.success(
        t('exportDialog.success', {
          facts: data.counts.worldFacts,
          experiences: data.counts.experiences,
          observations: data.counts.observations,
          entities: data.counts.entities,
          skillCards: data.counts.skillCards,
        }),
      );
      onOpenChange(false);
    } catch (err) {
      logger.error('导出记忆失败', err);
      toast.error(getErrorMessage(err, t('exportDialog.failed')));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('exportDialog.title')}</DialogTitle>
          <DialogDescription>
            {t('exportDialog.description', { name: bank?.name ?? '' })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3">
            <Label>{t('exportDialog.contentLabel')}</Label>
            {SECTION_OPTIONS.map((option: SectionOption) => (
              <div key={option.key} className="flex items-start gap-3">
                <Checkbox
                  id={`export-section-${option.key}`}
                  checked={checked.includes(option.key)}
                  onCheckedChange={(value: boolean) =>
                    toggleSection(option.key, value)
                  }
                  aria-label={t(`exportDialog.sections.${option.key}.label`)}
                />
                <div className="flex flex-col gap-0.5">
                  <Label
                    htmlFor={`export-section-${option.key}`}
                    className="cursor-pointer"
                  >
                    {t(`exportDialog.sections.${option.key}.label`)}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t(`exportDialog.sections.${option.key}.hint`)}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-2">
            <Label>{t('exportDialog.formatLabel')}</Label>
            <RadioGroup
              value={format}
              onValueChange={(value: string) => setFormat(value as ExportFormat)}
              className="flex gap-6"
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="json" id="export-format-json" />
                <Label htmlFor="export-format-json" className="cursor-pointer">
                  {t('exportDialog.formatJson')}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="markdown" id="export-format-markdown" />
                <Label
                  htmlFor="export-format-markdown"
                  className="cursor-pointer"
                >
                  {t('exportDialog.formatMarkdown')}
                </Label>
              </div>
            </RadioGroup>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={exporting}
          >
            {t('common:cancel')}
          </Button>
          <Button onClick={() => void handleExport()} disabled={exporting}>
            <Download aria-hidden />
            {exporting ? t('exportDialog.exporting') : t('common:export')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ExportMemoryDialog;

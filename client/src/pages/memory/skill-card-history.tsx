import { useState } from 'react';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, History, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { useMutation } from '@tanstack/react-query';
import type {
  SkillCardHistoryEntry,
  SkillCardRestoreResult,
  SkillCardView,
} from '@shared/api.interface';
import { skillCardRestore } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@client/src/components/ui/collapsible';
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

const REASON_LABEL_KEYS: Record<SkillCardHistoryEntry['reason'], string> = {
  merge: 'history.reason.merge',
  restore: 'history.reason.restore',
  repair: 'history.reason.repair',
};

const REASON_BADGE_VARIANT: Record<
  SkillCardHistoryEntry['reason'],
  'secondary' | 'outline'
> = {
  merge: 'secondary',
  restore: 'outline',
  repair: 'secondary',
};

/** examples 是 unknown[]，仅展示字符串元素 */
function stringExamplesOf(examples: unknown[]): string[] {
  return examples.filter(
    (example: unknown): example is string =>
      typeof example === 'string' && example.trim().length > 0,
  );
}

interface HistoryContentProps {
  entry: SkillCardHistoryEntry;
}

const HistoryContent: FC<HistoryContentProps> = ({ entry }) => {
  const { t } = useTranslation('skillCards');
  const examples: string[] = stringExamplesOf(entry.examples);
  const decision: SkillCardHistoryEntry['decisionGuidance'] = entry.decisionGuidance;

  return (
    <div className="flex flex-col gap-2 border-t pt-2">
      {entry.invocationGuide && (
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {t('history.invocationGuide')}
          </span>
          <p className="whitespace-pre-wrap break-words text-sm">{entry.invocationGuide}</p>
        </div>
      )}

      {entry.procedure.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {t('section.steps')}
          </span>
          <ol className="flex flex-col gap-1.5">
            {entry.procedure.map((step, idx: number) => (
              <li key={`v${entry.version}-step-${idx}`} className="text-sm">
                <span className="font-mono text-xs text-primary">{idx + 1}.</span>{' '}
                {step.step}
                {step.detail && (
                  <span className="block pl-4 text-xs text-muted-foreground">{step.detail}</span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {entry.parameters.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {t('section.parameters')}
          </span>
          <ul className="flex flex-col gap-1">
            {entry.parameters.map((param, idx: number) => (
              <li key={`v${entry.version}-param-${idx}`} className="text-sm">
                <span className="font-mono text-xs text-primary">{param.name}</span>
                {param.description && (
                  <span className="text-muted-foreground"> — {param.description}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {examples.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {t('section.examples')}
          </span>
          <ul className="flex flex-col gap-1">
            {examples.map((example: string, idx: number) => (
              <li
                key={`v${entry.version}-example-${idx}`}
                className="whitespace-pre-wrap break-words text-sm text-muted-foreground"
              >
                {example}
              </li>
            ))}
          </ul>
        </div>
      )}

      {decision && decision.preference.length + decision.antiPattern.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {t('history.decisionGuidance')}
          </span>
          <div className="flex flex-col gap-1">
            {decision.preference.map((p: string, idx: number) => (
              <span key={`v${entry.version}-pref-${idx}`} className="text-sm">
                <Badge variant="default">{t('section.preference')}</Badge> {p}
              </span>
            ))}
            {decision.antiPattern.map((p: string, idx: number) => (
              <span key={`v${entry.version}-anti-${idx}`} className="text-sm">
                <Badge variant="outline">{t('section.antiPattern')}</Badge> {p}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export interface SkillCardHistorySectionProps {
  card: SkillCardView;
  bankId: string;
  /** 还原成功后由页面刷新数据（列表 / 状态计数 / 事件时间线 / 详情） */
  onRestored: () => void;
}

const SkillCardHistorySection: FC<SkillCardHistorySectionProps> = ({
  card,
  bankId,
  onRestored,
}) => {
  const { t } = useTranslation('skillCards');
  const history: SkillCardHistoryEntry[] = card.contentHistory ?? [];
  const [openVersions, setOpenVersions] = useState<number[]>([]);
  const [confirmVersion, setConfirmVersion] = useState<number | null>(null);

  const restoreMutation = useMutation({
    mutationFn: (version: number) => skillCardRestore(bankId, card.id, version),
    retry: false,
    onSuccess: (result: SkillCardRestoreResult) => {
      toast.success(
        t('history.restoreSuccess', { from: result.restoredFrom, version: result.version }),
      );
      setOpenVersions([]);
      onRestored();
    },
    onError: (err: unknown) => {
      logger.error('技能卡版本还原失败', err);
      toast.error(getErrorMessage(err, t('history.restoreFailed')));
    },
  });

  const toggleVersion = (version: number, open: boolean): void => {
    setOpenVersions((prev: number[]) => {
      if (open) return prev.includes(version) ? prev : [...prev, version];
      return prev.filter((v: number) => v !== version);
    });
  };

  const requestRestore = (version: number): void => {
    if (restoreMutation.isPending) return;
    setConfirmVersion(version);
  };

  const confirmRestore = (): void => {
    const version: number | null = confirmVersion;
    setConfirmVersion(null);
    if (version === null || restoreMutation.isPending) return;
    restoreMutation.mutate(version);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <History className="h-4 w-4 text-primary" aria-hidden="true" />
        <span className="text-base font-medium">{t('history.title')}</span>
        <span className="font-mono text-xs text-muted-foreground">
          {t('history.count', { count: history.length })}
        </span>
      </div>

      {history.length === 0 ? (
        <span className="text-sm text-muted-foreground">{t('history.empty')}</span>
      ) : (
        <ul className="flex flex-col gap-2">
          {history.map((entry: SkillCardHistoryEntry) => {
            const open: boolean = openVersions.includes(entry.version);
            const restoring: boolean =
              restoreMutation.isPending && restoreMutation.variables === entry.version;
            const disabled: boolean = restoreMutation.isPending;
            return (
              <li
                key={`${entry.version}-${entry.capturedAt}`}
                className="flex flex-col gap-2 rounded-lg border p-3"
              >
                <Collapsible
                  className="flex flex-col gap-2"
                  open={open}
                  onOpenChange={(next: boolean) => toggleVersion(entry.version, next)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-primary">
                      v{entry.version}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatDateTime(entry.capturedAt)}
                    </span>
                    <Badge variant={REASON_BADGE_VARIANT[entry.reason]}>
                      {t(REASON_LABEL_KEYS[entry.reason])}
                    </Badge>
                    <div className="ml-auto flex items-center gap-1">
                      <CollapsibleTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t(open ? 'history.collapseAria' : 'history.expandAria', {
                            version: entry.version,
                          })}
                        >
                          {open ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                          {t(open ? 'history.collapse' : 'history.viewContent')}
                        </Button>
                      </CollapsibleTrigger>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => requestRestore(entry.version)}
                        disabled={disabled}
                        aria-label={t('history.restoreAria', { version: entry.version })}
                      >
                        {restoring ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RotateCcw className="h-4 w-4" />
                        )}
                        {t('history.restore')}
                      </Button>
                    </div>
                  </div>
                  <CollapsibleContent>
                    <HistoryContent entry={entry} />
                  </CollapsibleContent>
                </Collapsible>
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog
        open={confirmVersion !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setConfirmVersion(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('history.confirmTitle', {
                version: confirmVersion === null ? '—' : confirmVersion,
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t('history.confirmDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction disabled={restoreMutation.isPending} onClick={confirmRestore}>
              {t('history.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default SkillCardHistorySection;

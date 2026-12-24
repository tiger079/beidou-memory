import { useState } from 'react';
import dayjs from 'dayjs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Loader2, NotebookPen, Plus, RefreshCw, Trash2, Download, History, Eye } from 'lucide-react';
import { toast } from 'sonner';
import type { MentalModel, MentalModelDryRunResult } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import MentalModelHistoryDialog from '@client/src/components/memory/MentalModelHistoryDialog';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Markdown } from '@client/src/components/ui/markdown';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import {
  createMentalModel,
  deleteMentalModel,
  dryRunMentalModel,
  listMentalModels,
  refreshMentalModel,
} from '@client/src/api/memory/networks';
import { logger } from '@client/src/platform/logger';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';

const MODEL_PAGE_SIZE = 100;
const MODEL_PAGE_LIMIT = 50;

const MentalModelsPage = () => {
  const { selectedBankId, selectedBank } = useBanks();
  const queryClient = useQueryClient();
  const { t } = useTranslation('mentalModels');
  const [question, setQuestion] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<MentalModel | null>(null);
  const [historyTarget, setHistoryTarget] = useState<MentalModel | null>(null);
  const [dryRunTarget, setDryRunTarget] = useState<MentalModelDryRunResult | null>(null);

  const bankReady = selectedBankId !== '';

  const modelsQuery = useQuery<MentalModel[]>({
    queryKey: ['memory', 'mental-models', selectedBankId],
    enabled: bankReady,
    queryFn: async (): Promise<MentalModel[]> => {
      try {
        const collected: MentalModel[] = [];
        for (let page = 1; page <= MODEL_PAGE_LIMIT; page += 1) {
          const result = await listMentalModels({
            bankId: selectedBankId,
            page,
            pageSize: MODEL_PAGE_SIZE,
          });
          collected.push(...result.items);
          if (result.items.length < MODEL_PAGE_SIZE) break;
          if (collected.length >= result.total) break;
        }
        return collected;
      } catch (err) {
        logger.error('加载心智模型列表失败', err);
        throw err;
      }
    },
  });

  const models: MentalModel[] = modelsQuery.data ?? [];
  const loading = modelsQuery.isLoading;
  const error: string | null = modelsQuery.isError
    ? getErrorMessage(modelsQuery.error, t('loadFailed'))
    : null;

  const createMutation = useMutation<MentalModel, unknown, string>({
    mutationFn: (payload: string) => createMentalModel(selectedBankId, payload),
    retry: false,
    onSuccess: () => {
      setQuestion('');
      toast.success(t('createSuccess'));
      void queryClient.invalidateQueries({
        queryKey: ['memory', 'mental-models', selectedBankId],
      });
    },
    onError: (err) => {
      logger.error('新建心智模型失败', err);
      toast.error(getErrorMessage(err, t('createFailed')));
    },
  });

  const refreshMutation = useMutation<MentalModel, unknown, string>({
    mutationFn: (id: string) => refreshMentalModel(id),
    retry: false,
    onSuccess: () => {
      toast.success(t('refreshSuccess'));
      void queryClient.invalidateQueries({
        queryKey: ['memory', 'mental-models', selectedBankId],
      });
    },
    onError: (err) => {
      logger.error('刷新心智模型失败', err);
      toast.error(getErrorMessage(err, t('refreshFailed')));
    },
  });

  const dryRunMutation = useMutation<MentalModelDryRunResult, unknown, string>({
    mutationFn: (id: string) => dryRunMentalModel(id),
    retry: false,
    onSuccess: (data: MentalModelDryRunResult) => {
      setDryRunTarget(data);
    },
    onError: (err) => {
      logger.error('预览心智模型刷新失败', err);
      toast.error(getErrorMessage(err, t('previewFailed')));
    },
  });

  const deleteMutation = useMutation<void, unknown, string>({
    mutationFn: (id: string) => deleteMentalModel(id),
    retry: false,
    onSuccess: () => {
      toast.success(t('deleteSuccess'));
      setDeleteTarget(null);
      void queryClient.invalidateQueries({
        queryKey: ['memory', 'mental-models', selectedBankId],
      });
    },
    onError: (err) => {
      logger.error('删除心智模型失败', err);
      toast.error(getErrorMessage(err, t('deleteFailed')));
    },
  });

  const creating = createMutation.isPending;
  const deleting = deleteMutation.isPending;
  const refreshingId: string | null = refreshMutation.isPending
    ? (refreshMutation.variables ?? null)
    : null;

  const handleCreate = (): void => {
    const trimmed = question.trim();
    if (!bankReady || trimmed === '' || creating) return;
    createMutation.mutate(trimmed);
  };

  const handleRefresh = (id: string): void => {
    if (refreshingId !== null) return;
    refreshMutation.mutate(id);
  };

  const previewingId: string | null = dryRunMutation.isPending
    ? (dryRunMutation.variables ?? null)
    : null;

  const handleDryRun = (id: string): void => {
    if (dryRunMutation.isPending) return;
    dryRunMutation.mutate(id);
  };

  const handleDelete = (): void => {
    if (deleteTarget === null || deleting) return;
    deleteMutation.mutate(deleteTarget.id);
  };

  const dryRunDescription: string =
    dryRunTarget === null
      ? ''
      : t(dryRunTarget.changed === true ? 'previewDescChanged' : 'previewDescSame', {
          question: dryRunTarget.question,
          count: dryRunTarget.newMemoryCount,
        });

  const retryButton = (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void modelsQuery.refetch()}
      disabled={loading}
    >
      <RefreshCw aria-hidden />
      {t('common:retry')}
    </Button>
  );

  const handleExportMarkdown = (): void => {
    if (models.length === 0) return;
    const bankName = selectedBank?.name ?? t('export.defaultBank');
    const lines: string[] = [
      `# ${t('export.heading')}`,
      '',
      `- ${t('export.bank', { name: bankName })}`,
      `- ${t('export.time', { time: formatDateTime(new Date()) })}`,
      '',
    ];
    for (const model of models) {
      lines.push(`## ${model.question}`, '');
      lines.push(
        model.refreshedAt === null
          ? `> ${t('export.unrefreshed')}`
          : `> ${t('export.refreshedAt', { time: formatDateTime(model.refreshedAt) })}`,
        '',
      );
      lines.push(model.answer, '');
    }
    const blob = new Blob([lines.join('\n')], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${t('export.fileName', { stamp: dayjs().format('YYYYMMDD_HHmm') })}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success(t('export.success', { count: models.length }));
  };

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={NotebookPen}
      actions={retryButton}
    >
      <Card className="rounded-3xl">
        <CardContent className="flex flex-col gap-2 p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={question}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuestion(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === 'Enter') void handleCreate();
              }}
              placeholder={t('placeholder')}
              disabled={!bankReady}
              aria-label={t('questionAria')}
              className="min-w-0 flex-1"
            />
            <Button
              onClick={() => void handleCreate()}
              disabled={!bankReady || question.trim() === '' || creating}
            >
              {creating ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
              {t('addQuestion')}
            </Button>
            <Button
              variant="outline"
              onClick={handleExportMarkdown}
              disabled={!bankReady || models.length === 0}
              aria-label={t('exportAria')}
            >
              <Download aria-hidden />
              {t('exportMarkdown')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('description')}
          </p>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex flex-col gap-4">
          {[0, 1, 2].map((i: number) => (
            <Card key={i} className="rounded-3xl">
              <CardContent className="flex flex-col gap-3 p-6">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-16 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : error !== null ? (
        <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed p-10 text-center">
          <p className="text-sm text-muted-foreground">{error}</p>
          {retryButton}
        </div>
      ) : !bankReady ? (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t('selectBankFirst')}
        </div>
      ) : models.length === 0 ? (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t('empty')}
        </div>
      ) : (
        <div data-ai-section-type="card-list" className="flex flex-col gap-4">
          {models.map((model: MentalModel) => (
            <Card key={model.id} className="rounded-3xl">
              <CardContent className="flex flex-col gap-4 p-6">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="text-base font-medium break-words">{model.question}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {model.refreshedAt === null
                        ? t('unrefreshed')
                        : formatDateTime(model.refreshedAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setHistoryTarget(model)}
                      aria-label={t('historyAria', { question: model.question })}
                    >
                      <History aria-hidden />
                      {t('historyCount', { count: model.history.length })}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDryRun(model.id)}
                      disabled={previewingId !== null || refreshingId !== null}
                      aria-label={t('previewAria', { question: model.question })}
                    >
                      {previewingId === model.id ? (
                        <Loader2 className="animate-spin" aria-hidden />
                      ) : (
                        <Eye aria-hidden />
                      )}
                      {t('previewRefresh')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleRefresh(model.id)}
                      disabled={refreshingId === model.id}
                    >
                      {refreshingId === model.id ? (
                        <Loader2 className="animate-spin" aria-hidden />
                      ) : (
                        <RefreshCw aria-hidden />
                      )}
                      {t('refreshAnswer')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive"
                      onClick={() => setDeleteTarget(model)}
                      aria-label={t('deleteAria', { question: model.question })}
                    >
                      <Trash2 aria-hidden />
                      {t('common:delete')}
                    </Button>
                  </div>
                </div>
                {model.answer === '' ? (
                  <p className="text-sm text-muted-foreground">
                    {t('noAnswerHint')}
                  </p>
                ) : (
                  <div className="text-sm">
                    <Markdown>{model.answer}</Markdown>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <MentalModelHistoryDialog
        model={historyTarget}
        onOpenChange={(open: boolean) => {
          if (!open) setHistoryTarget(null);
        }}
      />

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('deleteTitle')}</DialogTitle>
            <DialogDescription>
              {t('deleteDesc', { question: deleteTarget?.question ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              {t('common:cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              {deleting ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {t('confirmDelete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dryRunTarget !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDryRunTarget(null);
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('previewDialogTitle')}</DialogTitle>
            <DialogDescription>{dryRunDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[60vh] gap-4 overflow-auto md:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-xl border p-4">
              <span className="text-xs font-medium text-muted-foreground">
                {t('currentAnswer')}
              </span>
              <div className="text-sm">
                {dryRunTarget?.currentAnswer === '' ? (
                  <span className="text-muted-foreground">{t('noAnswer')}</span>
                ) : (
                  <Markdown>{dryRunTarget?.currentAnswer ?? ''}</Markdown>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2 rounded-xl border border-primary/40 p-4">
              <span className="text-xs font-medium text-muted-foreground">
                {t('candidateAnswer')}
              </span>
              <div className="text-sm">
                <Markdown>{dryRunTarget?.candidateAnswer ?? ''}</Markdown>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDryRunTarget(null)}>
              {t('common:close')}
            </Button>
            <Button
              onClick={() => {
                if (dryRunTarget === null) return;
                const id = dryRunTarget.modelId;
                setDryRunTarget(null);
                handleRefresh(id);
              }}
              disabled={refreshingId !== null}
            >
              <RefreshCw aria-hidden />
              {t('applyRefresh')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};

export default MentalModelsPage;

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Loader2, RotateCcw, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { DocumentJob, DocumentJobStatus, PageResult } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Textarea } from '@client/src/components/ui/textarea';
import { createDocument, listDocuments } from '@client/src/api/memory/console';
import ExtractPreviewDialog from '@client/src/components/memory/ExtractPreviewDialog';
import { logger } from '@client/src/platform/logger';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';

const POLL_INTERVAL_MS = 5000;
const PAGE_SIZE = 10;
/** 单文件大小上限：超出直接拒选，避免几十 MB 日志卡死主线程 */
const MAX_FILE_BYTES = 1024 * 1024;
/** 与服务端 documents.content 上限保持一致 */
const MAX_CONTENT_CHARS = 200000;

function hasActiveJob(jobs: DocumentJob[]): boolean {
  return jobs.some((job: DocumentJob) => job.status === 'pending' || job.status === 'processing');
}

function statusBadgeClass(status: DocumentJobStatus): string {
  if (status === 'processing') return 'border-transparent bg-warning/15 text-warning';
  if (status === 'completed') return 'border-transparent bg-success/15 text-success';
  return '';
}

const STATUS_LABEL_KEYS: Record<DocumentJobStatus, string> = {
  pending: 'status.pending',
  processing: 'status.processing',
  completed: 'status.completed',
  failed: 'status.failed',
};

function statusVariant(status: DocumentJobStatus): 'secondary' | 'destructive' {
  if (status === 'failed') return 'destructive';
  return 'secondary';
}

const DocumentsPage = () => {
  const { t } = useTranslation('documents');
  const { selectedBankId } = useBanks();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const bankReady = selectedBankId !== '';

  // 库切换：重置到第 1 页
  useEffect(() => {
    setPage(1);
  }, [selectedBankId]);

  const jobsQuery = useQuery<PageResult<DocumentJob>>({
    queryKey: ['memory', 'documents', selectedBankId, page],
    enabled: bankReady,
    refetchInterval: (query) => {
      const current = query.state.data;
      if (current === undefined) return false;
      return hasActiveJob(current.items) ? POLL_INTERVAL_MS : false;
    },
    queryFn: async (): Promise<PageResult<DocumentJob>> => {
      try {
        return await listDocuments(selectedBankId, page, PAGE_SIZE);
      } catch (err) {
        logger.error('加载文档导入任务失败', err);
        throw err;
      }
    },
  });

  const jobs: DocumentJob[] = jobsQuery.data?.items ?? [];
  const total: number = jobsQuery.data?.total ?? 0;
  const loading = jobsQuery.isLoading;
  const error: string | null = jobsQuery.isError
    ? getErrorMessage(jobsQuery.error, t('listLoadFailed'))
    : null;

  const createMutation = useMutation<
    DocumentJob,
    unknown,
    { name: string; content: string }
  >({
    mutationFn: (payload: { name: string; content: string }) =>
      createDocument({ bankId: selectedBankId, name: payload.name, content: payload.content }),
    retry: false,
    onSuccess: () => {
      toast.success(t('created'));
      setName('');
      setContent('');
      if (fileInputRef.current !== null) fileInputRef.current.value = '';
      if (page > 1) setPage(1);
      void queryClient.invalidateQueries({ queryKey: ['memory', 'documents', selectedBankId] });
    },
    onError: (err) => {
      logger.error('创建文档导入任务失败', err);
      toast.error(getErrorMessage(err, t('createFailed')));
    },
  });

  const submitting = createMutation.isPending;

  const handleContentChange = (next: string): void => {
    if (next.length > MAX_CONTENT_CHARS) {
      toast.error(t('contentTooLong'));
      return;
    }
    setContent(next);
  };

  const handleSubmit = (): void => {
    const trimmedName = name.trim();
    if (!bankReady || trimmedName === '' || content.trim() === '' || submitting) return;
    createMutation.mutate({ name: trimmedName, content });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (file === undefined) return;
    if (file.size > MAX_FILE_BYTES) {
      toast.error(t('fileTooLarge'));
      if (fileInputRef.current !== null) fileInputRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev: ProgressEvent<FileReader>): void => {
      const text = typeof ev.target?.result === 'string' ? ev.target.result : '';
      if (text.length > MAX_CONTENT_CHARS) {
        toast.error(t('contentTooLong'));
        if (fileInputRef.current !== null) fileInputRef.current.value = '';
        return;
      }
      setContent(text);
      setName((prev: string) => (prev.trim() === '' ? file.name : prev));
    };
    reader.onerror = (): void => {
      toast.error(t('fileReadFailed'));
    };
    reader.readAsText(file);
  };

  const refillFromFailedJob = (job: DocumentJob): void => {
    setName(job.name);
    setContent('');
    toast.info(t('refilled'));
  };

  const canSubmit = bankReady && name.trim() !== '' && content.trim() !== '' && !submitting;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const importCard = (
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-4 p-6">
        <h2 className="text-base font-medium">{t('importTitle')}</h2>
        <div className="flex flex-col gap-2">
          <label htmlFor="doc-name" className="font-mono text-xs text-muted-foreground">
            {t('nameLabel')}
          </label>
          <Input
            id="doc-name"
            value={name}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
            placeholder={t('namePlaceholder')}
            disabled={!bankReady}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="doc-content" className="font-mono text-xs text-muted-foreground">
            {t('contentLabel')}
          </label>
          <Textarea
            id="doc-content"
            value={content}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
              handleContentChange(e.target.value)
            }
            placeholder={t('contentPlaceholder')}
            rows={10}
            disabled={!bankReady}
            className="font-mono"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md"
            onChange={handleFileChange}
            className="hidden"
            aria-label={t('fileAria')}
          />
          <Button
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            disabled={!bankReady}
          >
            <Upload aria-hidden />
            {t('chooseFile')}
          </Button>
          <Button onClick={() => void handleSubmit()} disabled={!canSubmit}>
            {submitting ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {t('startImport')}
          </Button>
          <ExtractPreviewDialog
            bankId={selectedBankId}
            content={content}
            disabled={!bankReady || content.trim() === '' || submitting}
          />
        </div>
      </CardContent>
    </Card>
  );

  const jobsList = loading ? (
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-3 p-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </CardContent>
    </Card>
  ) : error !== null ? (
    <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed p-10 text-center">
      <p className="text-sm text-muted-foreground">{error}</p>
      <Button variant="outline" size="sm" onClick={() => void jobsQuery.refetch()}>
        {t('common:retry')}
      </Button>
    </div>
  ) : !bankReady ? (
    <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
      {t('selectBank')}
    </div>
  ) : jobs.length === 0 ? (
    <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
      {t('noJobs')}
    </div>
  ) : (
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-4 p-6">
        <h2 className="text-base font-medium">{t('jobsTitle')}</h2>
        <div className="flex flex-col gap-2">
          {jobs.map((job: DocumentJob) => (
            <div
              key={job.id}
              className="flex flex-col gap-2 rounded-2xl border border-border/60 p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium break-words">{job.name}</span>
                <Badge
                  variant={statusVariant(job.status)}
                  className={statusBadgeClass(job.status)}
                >
                  {t(STATUS_LABEL_KEYS[job.status])}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  {t('chunkSummary', {
                    chunks: job.chunkCount,
                    retained: job.retainedCount,
                  })}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {formatDateTime(job.createdAt)}
                </span>
              </div>
              {job.status === 'failed' && (
                <div className="flex flex-wrap items-center gap-3">
                  {job.error !== null && (
                    <p className="text-xs break-words text-destructive">{job.error}</p>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => refillFromFailedJob(job)}
                  >
                    <RotateCcw aria-hidden />
                    {t('reimport')}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
        {total > PAGE_SIZE ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
            <span className="font-mono text-xs text-muted-foreground">
              {t('pagination', { total, page, totalPages })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((prev: number) => Math.max(1, prev - 1))}
              >
                {t('prevPage')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((prev: number) => prev + 1)}
              >
                {t('nextPage')}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={FileText}
    >
      {importCard}
      {jobsList}
    </PageShell>
  );
};

export default DocumentsPage;

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, FileText, Loader2, Upload } from 'lucide-react';
import type {
  DocumentJob,
  DocumentJobStatus,
  ExtractPreviewResult,
  PageResult,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Textarea } from '@client/src/components/ui/textarea';
import {
  createDocument,
  extractPreview,
  listDocuments,
} from '@client/src/api/memory/console';
import { formatDateTime } from '@client/src/utils/format';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';

const PAGE_SIZE = 10;
const POLL_INTERVAL_MS = 5000;
/** 单文件大小上限：超出直接拒选，避免几十 MB 日志卡死主线程 */
const MAX_FILE_BYTES = 1024 * 1024;
/** 与 documents.content 服务端上限（200000 字符）保持一致 */
const MAX_CONTENT_CHARS = 200000;
/** 提取预览接口的入参上限（20000 字符） */
const PREVIEW_MAX_CHARS = 20000;

const DOC_STATUS_META: Record<DocumentJobStatus, { label: string; className: string }> = {
  pending: {
    label: '待处理',
    className: 'border-transparent bg-muted/40 text-muted-foreground',
  },
  processing: {
    label: '处理中',
    className: 'border-transparent bg-info/15 text-info',
  },
  completed: {
    label: '已完成',
    className: 'border-transparent bg-success/15 text-success',
  },
  failed: {
    label: '失败',
    className: 'border-transparent bg-destructive/15 text-destructive',
  },
};

const hasActiveJob = (jobs: DocumentJob[]): boolean =>
  jobs.some(
    (job: DocumentJob) => job.status === 'pending' || job.status === 'processing',
  );

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

interface StatTileProps {
  label: string;
  hint: string;
  value: number | null;
}

const StatTile = ({ label, hint, value }: StatTileProps) => (
  <div className="bd-card rounded-2xl border border-border bg-card p-4">
    <div className="text-xs font-medium text-muted-foreground">{label}</div>
    {value === null ? (
      <Skeleton className="mt-2 h-8 w-14" />
    ) : (
      <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{value}</div>
    )}
    <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
  </div>
);

const JobsSkeleton = () => (
  <>
    {Array.from({ length: 5 }).map((_, index: number) => (
      <tr key={index} className="border-b border-border/60 last:border-0">
        <td className="py-2.5 pr-3">
          <Skeleton className="h-4 w-3/4" />
        </td>
        <td className="py-2.5 pr-3">
          <Skeleton className="h-5 w-16 rounded-full" />
        </td>
        <td className="py-2.5 pr-3">
          <Skeleton className="h-4 w-20" />
        </td>
        <td className="py-2.5 pr-3">
          <Skeleton className="h-4 w-28" />
        </td>
        <td className="py-2.5 pr-3">
          <Skeleton className="h-4 w-24" />
        </td>
      </tr>
    ))}
  </>
);

interface PreviewDialogProps {
  bankId: string;
  content: string;
  disabled: boolean;
}

/** 提取预览：只提取不落库，字段完全按接口返回渲染，不做推断 */
const PreviewDialog = ({ bankId, content, disabled }: PreviewDialogProps) => {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ExtractPreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const previewMutation = useMutation<ExtractPreviewResult, unknown, void>({
    mutationFn: () => extractPreview(bankId, content),
    retry: false,
    onSuccess: (data: ExtractPreviewResult) => setResult(data),
    onError: (err: unknown) => {
      logger.error('提取预览失败', err);
      setError(getErrorMessage(err, '提取预览失败'));
    },
  });

  const pending = previewMutation.isPending;
  const previewTooLong: boolean = content.length > PREVIEW_MAX_CHARS;

  const handleOpen = (): void => {
    setOpen(true);
    setResult(null);
    setError(null);
    previewMutation.mutate();
  };

  const occurredLabel = (start: string | null, end: string | null): string => {
    const from: string = start !== null ? start.slice(0, 10) : '未解析';
    if (end !== null) return `${from} 至 ${end.slice(0, 10)}`;
    return from;
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={handleOpen}
        disabled={disabled || pending || previewTooLong}
        title={
          previewTooLong
            ? `提取预览单次最多 ${PREVIEW_MAX_CHARS.toLocaleString()} 字符，请先精简正文`
            : '只提取不落库，看看会抽出什么'
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Eye aria-hidden />}
        提取预览
      </Button>
      <Dialog open={open} onOpenChange={(next: boolean) => setOpen(next)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>提取预览</DialogTitle>
            <DialogDescription>
              只跑提取链路、不写库也不写审计；实际导入的结果可能与预览略有出入。
            </DialogDescription>
          </DialogHeader>
          <div className="flex max-h-[60vh] flex-col gap-4 overflow-auto">
            {pending && (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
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
                  <Badge variant="secondary">分块 {result.chunks}</Badge>
                  <Badge variant="secondary">事实 {result.facts.length}</Badge>
                  <Badge variant="secondary">经验 {result.experiences.length}</Badge>
                  <Badge variant="secondary">实体 {result.entities.length}</Badge>
                  <Badge variant="secondary">关系 {result.relations.length}</Badge>
                  {result.degradedChunks > 0 && (
                    <Badge variant="destructive">降级块 {result.degradedChunks}</Badge>
                  )}
                  <span>耗时 {(result.durationMs / 1000).toFixed(1)} 秒</span>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">事实</span>
                  {result.facts.length === 0 ? (
                    <p className="text-sm text-muted-foreground">没有抽出事实。</p>
                  ) : (
                    result.facts.map((fact, index: number) => (
                      <div
                        key={index}
                        className="flex flex-col gap-1 rounded-xl border bg-background/40 px-3 py-2"
                      >
                        <p className="text-sm break-words">{fact.content}</p>
                        <div className="flex flex-wrap gap-2 font-mono text-xs text-muted-foreground">
                          <span>{occurredLabel(fact.occurredAt, fact.occurredEnd)}</span>
                          {fact.entities.length > 0 && (
                            <span>实体：{fact.entities.join('，')}</span>
                          )}
                          {fact.causedBy.length > 0 && (
                            <span>因：{fact.causedBy.join('；')}</span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {result.experiences.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">经验</span>
                    {result.experiences.map((item: string, index: number) => (
                      <p
                        key={index}
                        className="rounded-xl border bg-background/40 px-3 py-2 text-sm break-words"
                      >
                        {item}
                      </p>
                    ))}
                  </div>
                )}

                {result.relations.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">关系</span>
                    {result.relations.map(
                      (rel: { src: string; dst: string; relation: string }, index: number) => (
                        <p key={index} className="font-mono text-xs break-words">
                          {rel.src} —[{rel.relation}]→ {rel.dst}
                        </p>
                      ),
                    )}
                  </div>
                )}

                {result.degradedChunks > 0 && (
                  <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                    其中 {result.degradedChunks} 个块二分后仍失败，真实导入时这些块会降级为原文整存。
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

const BankDocumentsPage = () => {
  const { selectedBank, selectedBankId, loading: banksLoading } = useBanks();
  const { page, setPage } = useBankViewState();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const bankReady = selectedBankId !== '';

  // 切库：回到第 1 页（URL 是分页的事实源）
  const prevBankRef = useRef(selectedBankId);
  useEffect(() => {
    if (prevBankRef.current === selectedBankId) return;
    prevBankRef.current = selectedBankId;
    setName('');
    setContent('');
    setFormError(null);
    setFileError(null);
    if (page !== 1) setPage(1);
  }, [page, selectedBankId, setPage]);

  const jobsQuery = useQuery<PageResult<DocumentJob>>({
    queryKey: ['v3-bank-documents', selectedBankId, page],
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

  const createMutation = useMutation<
    DocumentJob,
    unknown,
    { name: string; content: string }
  >({
    mutationFn: (payload: { name: string; content: string }) =>
      createDocument({
        bankId: selectedBankId,
        name: payload.name,
        content: payload.content,
      }),
    retry: false,
    onSuccess: () => {
      setName('');
      setContent('');
      setFormError(null);
      setFileError(null);
      if (fileInputRef.current !== null) fileInputRef.current.value = '';
      if (page !== 1) setPage(1);
      void queryClient.invalidateQueries({
        queryKey: ['v3-bank-documents', selectedBankId],
      });
    },
    onError: (err: unknown) => {
      logger.error('创建文档导入任务失败', err);
      setFormError(getErrorMessage(err, '创建导入任务失败'));
    },
  });

  const jobs: DocumentJob[] = jobsQuery.data?.items ?? [];
  const total: number = jobsQuery.data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const overLimit: boolean = content.length > MAX_CONTENT_CHARS;
  const submitting: boolean = createMutation.isPending;

  const listError: string | null = jobsQuery.isError
    ? getErrorMessage(jobsQuery.error, '加载导入任务失败')
    : null;

  const inFlightOnPage: number = jobs.filter(
    (job: DocumentJob) => job.status === 'pending' || job.status === 'processing',
  ).length;
  const failedOnPage: number = jobs.filter(
    (job: DocumentJob) => job.status === 'failed',
  ).length;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file === undefined) return;
    if (!/\.(txt|md)$/i.test(file.name)) {
      setFileError('只支持 .txt / .md 文件');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFileError('文件超过 1 MB（约 200000 字符），请拆分后再导入');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev: ProgressEvent<FileReader>): void => {
      const text: string = typeof ev.target?.result === 'string' ? ev.target.result : '';
      if (text.length > MAX_CONTENT_CHARS) {
        setFileError('文件正文超过 200000 字符上限，请拆分后再导入');
        return;
      }
      setContent(text);
      setName((prev: string) => (prev.trim() === '' ? file.name : prev));
      setFileError(null);
      setFormError(null);
    };
    reader.onerror = (): void => setFileError('文件读取失败，请重试');
    reader.readAsText(file);
  };

  const handleSubmit = (): void => {
    if (!bankReady || submitting) return;
    const trimmedName: string = name.trim();
    if (trimmedName === '') {
      setFormError('请填写任务名称');
      return;
    }
    if (content.trim() === '') {
      setFormError('请粘贴正文或选择 .txt / .md 文件');
      return;
    }
    if (overLimit) {
      setFormError(`正文超过 ${MAX_CONTENT_CHARS} 字符上限，请拆分后再导入`);
      return;
    }
    setFormError(null);
    createMutation.mutate({ name: trimmedName, content });
  };

  const canSubmit: boolean =
    bankReady && !submitting && name.trim() !== '' && content.trim() !== '' && !overLimit;

  if (!banksLoading && !bankReady) {
    return (
      <PageShell
        title="文档导入"
        description="粘贴正文或上传 txt/md，分批抽进入当前库。"
        icon={FileText}
      >
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          当前还没有可用的记忆库：先注册智能体，再回到这里导入文档。
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="文档导入"
      description="粘贴正文或上传 txt/md，分批抽进入当前库。"
      icon={FileText}
    >
      <div
        className="grid gap-3 sm:grid-cols-3"
        data-ai-section-type="card-stat"
      >
        <StatTile
          label="任务总数"
          hint="本库导入任务累计"
          value={jobsQuery.isPending ? null : total}
        />
        <StatTile
          label="本页在途"
          hint="待处理与处理中"
          value={jobsQuery.isPending ? null : inFlightOnPage}
        />
        <StatTile
          label="本页失败"
          hint="需拆分或换编码重试"
          value={jobsQuery.isPending ? null : failedOnPage}
        />
      </div>

      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-foreground">新建导入任务</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              正文按块抽取写入本库；单次正文上限 {MAX_CONTENT_CHARS.toLocaleString()} 字符，
              文件上限 1 MB。
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            {selectedBank?.name ?? '当前库'}
          </span>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="v3-doc-name" className="text-xs text-muted-foreground">
              任务名称
            </Label>
            <Input
              id="v3-doc-name"
              value={name}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                setName(event.target.value);
                setFormError(null);
              }}
              placeholder="例如：出口防火墙策略复核清单"
              disabled={!bankReady}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="v3-doc-content" className="text-xs text-muted-foreground">
                正文
              </Label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  overLimit ? 'text-destructive' : 'text-muted-foreground'
                }`}
              >
                {content.length.toLocaleString()} / {MAX_CONTENT_CHARS.toLocaleString()}
              </span>
            </div>
            <Textarea
              id="v3-doc-content"
              value={content}
              rows={8}
              onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => {
                setContent(event.target.value);
                setFormError(null);
              }}
              placeholder="粘贴运维手册、变更记录或日志片段…"
              className="min-h-[168px] font-mono text-xs"
              disabled={!bankReady}
            />
            {overLimit && (
              <p className="text-xs text-destructive">
                超过 {MAX_CONTENT_CHARS.toLocaleString()} 字符上限，请拆分后再导入。
              </p>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md"
            className="hidden"
            aria-label="选择要导入的 txt 或 md 文件"
            onChange={handleFileChange}
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={!bankReady || submitting}
            >
              <Upload aria-hidden />
              选择文件
            </Button>
            <PreviewDialog
              bankId={selectedBankId}
              content={content}
              disabled={!bankReady || submitting || content.trim() === '' || overLimit}
            />
            <Button onClick={handleSubmit} disabled={!canSubmit} className="ml-auto">
              {submitting ? <Loader2 className="animate-spin" aria-hidden /> : null}
              开始导入
            </Button>
          </div>

          {fileError !== null && (
            <p className="text-xs text-destructive">{fileError}</p>
          )}
          {formError !== null && (
            <p role="alert" className="text-xs text-destructive">
              {formError}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            选择文件只会把文本读进上面的正文框，确认名称后点「开始导入」才创建任务。
          </p>
        </div>
      </section>

      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-foreground">导入任务</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              分块数与已写入条数由抽取链路实时更新，在途任务每 5 秒刷新。
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void jobsQuery.refetch()}
            disabled={!bankReady || jobsQuery.isFetching}
          >
            刷新
          </Button>
        </div>

        {listError !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            <span className="min-w-0 break-words text-destructive">{listError}</span>
            <Button variant="outline" size="sm" onClick={() => void jobsQuery.refetch()}>
              重试
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    文档名
                  </th>
                  <th scope="col" className="w-[110px] py-2 pr-3 font-medium">
                    状态
                  </th>
                  <th scope="col" className="w-[140px] py-2 pr-3 font-medium">
                    分块 / 已写入
                  </th>
                  <th scope="col" className="w-[170px] py-2 pr-3 font-medium">
                    提交时间
                  </th>
                  <th scope="col" className="w-[240px] py-2 pr-3 font-medium">
                    错误
                  </th>
                </tr>
              </thead>
              <tbody>
                {jobsQuery.isPending ? (
                  <JobsSkeleton />
                ) : jobs.length === 0 ? (
                  <tr className="border-0">
                    <td colSpan={5} className="py-8 text-center text-xs text-muted-foreground">
                      还没有导入任务：粘贴一段文本或选一个文件，就会创建第一条。
                    </td>
                  </tr>
                ) : (
                  jobs.map((job: DocumentJob) => {
                    const meta = DOC_STATUS_META[job.status];
                    return (
                      <tr
                        key={job.id}
                        className="border-b border-border/60 last:border-0 hover:bg-accent/40"
                      >
                        <td className="py-2.5 pr-3">
                          <span className="block break-words" title={job.name}>
                            {job.name}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant="outline" className={meta.className}>
                            {meta.label}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums text-muted-foreground">
                          {job.retainedCount} / {job.chunkCount}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                          {formatDateTime(job.createdAt)}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-destructive">
                          {job.error !== null ? (
                            <span className="block break-words" title={job.error}>
                              {clip(job.error, 80)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {total > PAGE_SIZE && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <span className="font-mono text-xs text-muted-foreground">
              共 {total} 条 · 第 {page} / {totalPages} 页
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                上一页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </Button>
            </div>
          </div>
        )}
      </section>
    </PageShell>
  );
};

export default BankDocumentsPage;

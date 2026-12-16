import { useMemo, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, MouseEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BrainCircuit,
  Eye,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  MentalModel,
  MentalModelDryRunResult,
  PageResult,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  createMentalModel,
  deleteMentalModel,
  dryRunMentalModel,
  listMentalModels,
  refreshMentalModel,
} from '@client/src/api/memory/networks';
import { Badge } from '@client/src/components/ui/badge';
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';

const PAGE_SIZE = 10;

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** 与真实列表同构的骨架：问题行 + 答案两行 + 元信息，避免加载完布局跳动 */
const ModelListSkeleton = ({ rows = PAGE_SIZE }: { rows?: number }) => (
  <div className="divide-y divide-border rounded-xl border bg-card">
    {Array.from({ length: rows }).map((_v: unknown, index: number) => (
      <div key={index} className="flex flex-col gap-2 p-4">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    ))}
  </div>
);

const SummaryTile = ({
  label,
  value,
  hint,
  loading,
}: {
  label: string;
  value: string;
  hint: string;
  loading: boolean;
}) => (
  <div className="bd-card rounded-2xl border border-border bg-card px-4 py-3">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    {loading ? (
      <Skeleton className="mt-2 h-7 w-20" />
    ) : (
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">{value}</p>
    )}
    <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
  </div>
);

const BankMentalModelsPage = () => {
  const { selectedBankId: bankId, loading: banksLoading } = useBanks();
  const queryClient = useQueryClient();

  const [page, setPage] = useState<number>(1);
  const [question, setQuestion] = useState<string>('');
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [detail, setDetail] = useState<MentalModel | null>(null);
  const [dryRun, setDryRun] = useState<MentalModelDryRunResult | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MentalModel | null>(null);
  /** 行内错误提示（刷新 / 预览 / 删除失败时展示，不静默） */
  const [actionError, setActionError] = useState<string | null>(null);

  const listKey = ['v3-mental-models', bankId] as const;

  const modelsQuery = useQuery<PageResult<MentalModel>>({
    queryKey: [...listKey, page],
    enabled: bankId !== '',
    retry: false,
    queryFn: () => listMentalModels({ bankId, page, pageSize: PAGE_SIZE }),
  });

  const summaryQuery = useQuery<PageResult<MentalModel>>({
    queryKey: [...listKey, 'summary'],
    enabled: bankId !== '',
    retry: false,
    queryFn: () => listMentalModels({ bankId, page: 1, pageSize: 200 }),
  });

  const summaryModels: MentalModel[] = summaryQuery.data?.items ?? [];
  const latestUpdatedAt: string | null = useMemo(() => {
    let latest: string | null = null;
    summaryModels.forEach((model: MentalModel) => {
      const candidate: string = model.refreshedAt ?? model.createdAt;
      if (latest === null || new Date(candidate).getTime() > new Date(latest).getTime()) {
        latest = candidate;
      }
    });
    return latest;
  }, [summaryModels]);
  const invalidateList = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: listKey });
  };

  const createMutation = useMutation<MentalModel, unknown, string>({
    mutationFn: (payload: string) => createMentalModel(bankId, payload),
    retry: false,
    onSuccess: async (): Promise<void> => {
      setQuestion('');
      setCreateOpen(false);
      setActionError(null);
      setPage(1);
      toast.success('心智模型已新建');
      await invalidateList();
    },
    onError: (err: unknown): void => {
      setActionError(getErrorMessage(err, '新建心智模型失败'));
    },
  });

  // refresh / dryRun 在 api 层已显式设置 180s 超时（长耗时 LLM 链路）
  const refreshMutation = useMutation<MentalModel, unknown, string>({
    mutationFn: (id: string) => refreshMentalModel(id),
    retry: false,
    onSuccess: async (): Promise<void> => {
      setActionError(null);
      toast.success('已刷新该心智模型');
      await invalidateList();
    },
    onError: (err: unknown): void => {
      setActionError(getErrorMessage(err, '刷新心智模型失败'));
    },
  });

  const dryRunMutation = useMutation<MentalModelDryRunResult, unknown, string>({
    mutationFn: (id: string) => dryRunMentalModel(id),
    retry: false,
    onSuccess: (data: MentalModelDryRunResult): void => {
      setActionError(null);
      setDryRun(data);
    },
    onError: (err: unknown): void => {
      setActionError(getErrorMessage(err, '预览刷新失败'));
    },
  });

  const deleteMutation = useMutation<void, unknown, string>({
    mutationFn: (id: string) => deleteMentalModel(id),
    retry: false,
    onSuccess: async (): Promise<void> => {
      setDeleteTarget(null);
      setActionError(null);
      toast.success('心智模型已删除');
      await invalidateList();
    },
    onError: (err: unknown): void => {
      setActionError(getErrorMessage(err, '删除心智模型失败'));
    },
  });

  const models: MentalModel[] = modelsQuery.data?.items ?? [];
  const total: number = modelsQuery.data?.total ?? 0;
  const summaryTotal: number = summaryQuery.data?.total ?? total;
  const totalPages: number = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const creating: boolean = createMutation.isPending;
  const refreshingId: string | null = refreshMutation.isPending
    ? (refreshMutation.variables ?? null)
    : null;
  const previewingId: string | null = dryRunMutation.isPending
    ? (dryRunMutation.variables ?? null)
    : null;

  const handleCreate = (): void => {
    const trimmed: string = question.trim();
    if (bankId === '' || trimmed === '' || creating) return;
    createMutation.mutate(trimmed);
  };

  const handleRefresh = (model: MentalModel): void => {
    if (refreshMutation.isPending) return;
    setActionError(null);
    refreshMutation.mutate(model.id);
  };

  const handleDryRun = (model: MentalModel): void => {
    if (dryRunMutation.isPending) return;
    setActionError(null);
    dryRunMutation.mutate(model.id);
  };

  const refreshLabel: string =
    detail === null || detail.refreshedAt === null
      ? '尚未刷新'
      : `更新于 ${formatDateTime(detail.refreshedAt)}`;

  const showBankHint: boolean = banksLoading || bankId === '';

  return (
    <PageShell
      title="心智模型"
      description="围绕核心问题持续刷新的结论"
      icon={BrainCircuit}
      actions={
        <Button size="sm" onClick={() => setCreateOpen(true)} disabled={bankId === ''}>
          <Plus aria-hidden />
          新建
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3" data-ai-section-type="card-stat">
        <SummaryTile
          label="心智模型数"
          value={summaryTotal.toLocaleString('zh-CN')}
          hint="本库当前模型总数"
          loading={summaryQuery.isPending}
        />
        <SummaryTile
          label="覆盖记忆"
          value="—"
          hint="列表接口未返回每模型覆盖条数"
          loading={false}
        />
        <SummaryTile
          label="最近更新"
          value={latestUpdatedAt === null ? '—' : formatDateTime(latestUpdatedAt)}
          hint="按已刷新时间取最新"
          loading={summaryQuery.isPending}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          本库共 <span className="font-mono tabular-nums">{total}</span> 个心智模型，每页{' '}
          {PAGE_SIZE} 个
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={modelsQuery.isFetching}
          onClick={() => void modelsQuery.refetch()}
        >
          <RefreshCw className={modelsQuery.isFetching ? 'animate-spin' : undefined} aria-hidden />
          刷新列表
        </Button>
      </div>

      {actionError !== null && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2">
          <p className="text-sm text-destructive">{actionError}</p>
          <Button variant="ghost" size="sm" onClick={() => setActionError(null)}>
            关闭
          </Button>
        </div>
      )}

      {showBankHint ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {banksLoading ? '正在读取记忆库…' : '请先在页面顶部的记忆库选择器里选一个库。'}
        </div>
      ) : modelsQuery.isLoading ? (
        <ModelListSkeleton />
      ) : modelsQuery.isError ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <p className="text-sm text-destructive">
            {getErrorMessage(modelsQuery.error, '加载心智模型列表失败')}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={modelsQuery.isFetching}
            onClick={() => void modelsQuery.refetch()}
          >
            重试
          </Button>
        </div>
      ) : models.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center">
          <BrainCircuit className="h-8 w-8 text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">
            本库还没有心智模型。输入一个你希望记忆库持续回答的核心问题，刷新后会生成结论。
          </p>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden />
            新建第一个心智模型
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-xl border bg-card">
          {models.map((model: MentalModel) => (
            <div
              key={model.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  className="block max-w-full truncate text-left text-sm font-medium hover:underline"
                  title={model.question}
                  aria-label={`查看心智模型：${model.question}`}
                  onClick={() => setDetail(model)}
                >
                  {model.question}
                </button>
                <p
                  className="mt-1 line-clamp-2 max-w-[640px] text-xs leading-5 text-muted-foreground"
                  title={model.answer}
                >
                  {clip(model.answer, 160)}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums">
                    {model.refreshedAt === null
                      ? '尚未刷新'
                      : `更新于 ${formatDateTime(model.refreshedAt)}`}
                  </span>
                  <span>创建于 {formatDateTime(model.createdAt)}</span>
                  {model.history.length > 0 && (
                    <Badge variant="outline" className="font-mono tabular-nums">
                      历史 {model.history.length} 版
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`查看心智模型全文：${model.question}`}
                  onClick={() => setDetail(model)}
                >
                  <FileText aria-hidden />
                  详情
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`预览刷新：${model.question}`}
                  disabled={dryRunMutation.isPending || refreshMutation.isPending}
                  onClick={() => handleDryRun(model)}
                >
                  {previewingId === model.id ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <Eye aria-hidden />
                  )}
                  预览
                </Button>
                <Button
                  size="sm"
                  aria-label={`刷新心智模型：${model.question}`}
                  disabled={refreshMutation.isPending || dryRunMutation.isPending}
                  onClick={() => handleRefresh(model)}
                >
                  {refreshingId === model.id ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <RefreshCw aria-hidden />
                  )}
                  刷新
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`删除心智模型：${model.question}`}
                  className="text-destructive"
                  onClick={() => setDeleteTarget(model)}
                >
                  <Trash2 aria-hidden />
                  删除
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          第 <span className="font-mono tabular-nums">{page}</span> /{' '}
          <span className="font-mono tabular-nums">{totalPages}</span> 页
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || modelsQuery.isFetching}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages || modelsQuery.isFetching}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </Button>
        </div>
      </div>

      {/* 新建 */}
      <Dialog
        open={createOpen}
        onOpenChange={(open: boolean) => {
          setCreateOpen(open);
          if (!open) setQuestion('');
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>新建心智模型</DialogTitle>
            <DialogDescription>
              输入一个核心问题，例如「本库对防火墙策略变更的处置口径是什么」。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input
              value={question}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                setQuestion(event.target.value)
              }
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleCreate();
                }
              }}
              placeholder="要记忆库持续回答的核心问题"
              aria-label="心智模型核心问题"
              disabled={creating}
            />
            <p className="text-xs text-muted-foreground">
              新建后点击「刷新」才会产出结论，需要 LLM 跑一次，可能耗时数十秒。
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button onClick={handleCreate} disabled={creating || question.trim() === ''}>
              {creating && <Loader2 className="animate-spin" aria-hidden />}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 详情 */}
      <Dialog
        open={detail !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="break-words">{detail?.question ?? ''}</DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {refreshLabel}
            </DialogDescription>
          </DialogHeader>
          {detail !== null && (
            <div className="flex flex-col gap-4">
              <Markdown className="text-sm">{detail.answer}</Markdown>
              {detail.history.length > 0 && (
                <div className="border-t border-border pt-3">
                  <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                    覆盖前历史（最近 {detail.history.length} 版）
                  </h3>
                  <ol className="flex flex-col gap-2">
                    {detail.history.map((entry, index: number) => (
                      <li
                        key={`${entry.capturedAt}-${index}`}
                        className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2"
                      >
                        <p className="font-mono text-xs text-muted-foreground">
                          记于 {formatDateTime(entry.capturedAt)}
                          {entry.refreshedAt !== null
                            ? `，原更新于 ${formatDateTime(entry.refreshedAt)}`
                            : ''}
                        </p>
                        <p className="mt-1 line-clamp-3 text-sm break-words whitespace-pre-wrap">
                          {entry.answer}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 预览刷新（dry-run） */}
      <Dialog
        open={dryRun !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDryRun(null);
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>预览刷新结果</DialogTitle>
            <DialogDescription>
              {dryRun === null
                ? ''
                : dryRun.changed
                  ? '候选答案与当前答案不同，确认后再点「刷新」落库。'
                  : '候选答案与当前答案一致，刷新不会产生变化。'}
            </DialogDescription>
          </DialogHeader>
          {dryRun !== null && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline" className="font-mono tabular-nums">
                  新增记忆 {dryRun.newMemoryCount} 条
                </Badge>
                <Badge variant={dryRun.changed ? 'default' : 'secondary'}>
                  {dryRun.changed ? '有变更' : '无变更'}
                </Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-xs font-medium text-muted-foreground">当前答案</h3>
                  <div className="max-h-[40vh] overflow-y-auto rounded-lg border border-border/70 bg-muted/20 p-3">
                    <Markdown className="text-sm">{dryRun.currentAnswer}</Markdown>
                  </div>
                </div>
                <div>
                  <h3 className="mb-2 text-xs font-medium text-muted-foreground">候选答案</h3>
                  <div className="max-h-[40vh] overflow-y-auto rounded-lg border border-primary/40 bg-primary/5 p-3">
                    <Markdown className="text-sm">{dryRun.candidateAnswer}</Markdown>
                  </div>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                预览不落库：答案、历史与水位都不写。确认无误后回到列表点「刷新」。
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除二次确认 */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除这个心智模型？</AlertDialogTitle>
            <AlertDialogDescription>
              「{deleteTarget?.question ?? ''}」及其答案历史会被删除，删除后不可恢复；记忆库本身与其它记忆不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(event: MouseEvent) => {
                event.preventDefault();
                if (deleteTarget !== null) deleteMutation.mutate(deleteTarget.id);
              }}
            >
              {deleteMutation.isPending && <Loader2 className="animate-spin" aria-hidden />}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
};

export default BankMentalModelsPage;

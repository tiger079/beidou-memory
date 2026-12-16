import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowRight, RotateCcw, ThumbsDown, ThumbsUp } from 'lucide-react';
import type {
  PageResult,
  SkillCandidateView,
  SkillCardActionResult,
  SkillCardRestoreResult,
  SkillCardStatus,
  SkillCardView,
  SkillEventItem,
} from '@shared/api.interface';
import {
  SKILL_CARD_STATUSES,
  SKILL_CARD_STATUS_LABELS,
  SKILL_EVENT_TYPE_LABELS,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import { bankHref } from '@client/src/components/memory/bank-views';
import {
  getSkillCardStatusCounts,
  listSkillCardEvents,
  listSkillCards,
  skillCardArchive,
  skillCardFeedback,
  skillCardRehab,
  skillCardRestore,
} from '@client/src/api/memory/console';
import { listSkillCandidates } from '@client/src/api/memory/skill-candidates';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime, toLocalTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

const PAGE_SIZE = 10;
/** 事件时间线一次取 50 条，达到则该视为截断 */
const EVENTS_PAGE_SIZE = 50;
const CANDIDATE_PREVIEW_SIZE = 5;
const ARCHIVE_ETA = 0.25;

type StatusFilter = 'all' | SkillCardStatus;

const STATUS_FILTERS: StatusFilter[] = ['all', ...SKILL_CARD_STATUSES];

const STATUS_BADGE_CLASS: Record<SkillCardStatus, string> = {
  candidate: 'border-transparent bg-warning/15 text-warning',
  active: 'border-transparent bg-success/15 text-success',
  archived: 'border-transparent bg-muted text-muted-foreground',
};

/** 阈值说明与状态机同口径（candidateTrials=3 / minEta=0.5 / archiveEta=0.25 / idle=30 天） */
const STATUS_NOTES: Record<SkillCardStatus, string> = {
  candidate: '试验不足 3 次，或 η 未达 0.5',
  active: '试验 ≥ 3 次且 η ≥ 0.5',
  archived: 'η < 0.25，或 30 天无事件',
};

const CLASSIFIER_LABELS: Record<string, string> = {
  create: '新建',
  merge: '归并',
  supersede: '取代',
  ignore: '等价忽略',
};

const isStatusFilter = (value: string): value is StatusFilter =>
  (STATUS_FILTERS as readonly string[]).includes(value);

const EtaMeter = ({ eta }: { eta: number }) => {
  const low: boolean = eta < ARCHIVE_ETA;
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
        <span
          className={`block h-full rounded-full ${low ? 'bg-warning' : 'bg-primary'}`}
          style={{ width: `${Math.max(2, Math.round(eta * 100))}%` }}
        />
      </span>
      <span
        className={`font-mono text-xs tabular-nums ${low ? 'text-warning' : 'text-foreground/90'}`}
      >
        {eta.toFixed(2)}
      </span>
    </span>
  );
};

const SkillStatusBadge = ({ status }: { status: SkillCardStatus }) => (
  <Badge variant="outline" className={STATUS_BADGE_CLASS[status]}>
    {SKILL_CARD_STATUS_LABELS[status]}
  </Badge>
);

const TableSkeleton = () => (
  <>
    {Array.from({ length: 5 }).map((_, rowIndex: number) => (
      <tr key={rowIndex} className="border-b border-border/60 last:border-0">
        {Array.from({ length: 6 }).map((__, colIndex: number) => (
          <td key={colIndex} className="py-2.5 pr-3">
            <Skeleton className="h-4 w-full" />
          </td>
        ))}
      </tr>
    ))}
  </>
);

const SectionLabel = ({ children }: { children: ReactNode }) => (
  <span className="text-xs font-medium text-muted-foreground">{children}</span>
);

const BankSkillsPage = () => {
  const { selectedBank, selectedBankId, loading: banksLoading } = useBanks();
  const queryClient = useQueryClient();
  const { page, q, setPage, setFilter } = useBankViewState();
  const [keyword, setKeyword] = useState(q);
  const [status, setStatus] = useState<StatusFilter>('all');

  const [detail, setDetail] = useState<SkillCardView | null>(null);
  const [actionError, setActionError] = useState('');
  const [restoreVersion, setRestoreVersion] = useState('');
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreNote, setRestoreNote] = useState('');

  const listQuery = useQuery<PageResult<SkillCardView>>({
    queryKey: ['memory', 'skill-cards', selectedBankId, page, status, q],
    enabled: Boolean(selectedBankId),
    queryFn: () =>
      listSkillCards({
        bankId: selectedBankId,
        page,
        pageSize: PAGE_SIZE,
        status: status === 'all' ? undefined : status,
        keyword: q.length > 0 ? q : undefined,
      }),
  });

  const countsQuery = useQuery<Record<SkillCardStatus, number>>({
    queryKey: ['memory', 'skill-cards', 'status-counts', selectedBankId],
    enabled: Boolean(selectedBankId),
    queryFn: () => getSkillCardStatusCounts(selectedBankId),
  });

  const candidatesQuery = useQuery<PageResult<SkillCandidateView>>({
    queryKey: ['memory', 'skill-candidates', 'preview', selectedBankId],
    enabled: Boolean(selectedBankId),
    queryFn: () =>
      listSkillCandidates(selectedBankId, 'pending', 1, CANDIDATE_PREVIEW_SIZE),
  });

  const detailBankId: string = detail?.bankId ?? '';
  const detailSkillId: string = detail?.id ?? '';

  const eventsQuery = useQuery<PageResult<SkillEventItem>>({
    queryKey: ['memory', 'skill-cards', 'events', detailBankId, detailSkillId],
    enabled: detail !== null,
    queryFn: () =>
      listSkillCardEvents(detailBankId, detailSkillId, 1, EVENTS_PAGE_SIZE),
  });

  /** 还原后按同名回查最新快照（无单卡详情接口），保持弹窗内容与库内一致 */
  const refreshDetail = async (card: SkillCardView): Promise<void> => {
    try {
      const refreshed: PageResult<SkillCardView> = await listSkillCards({
        bankId: card.bankId,
        page: 1,
        pageSize: 20,
        keyword: card.name,
      });
      const found: SkillCardView | undefined = refreshed.items.find(
        (item: SkillCardView) => item.id === card.id,
      );
      if (found) setDetail(found);
    } catch (err) {
      logger.warn('技能卡详情回查失败，保留当前快照', err);
    }
  };

  const actionMutation = useMutation<
    SkillCardActionResult,
    unknown,
    { card: SkillCardView; kind: 'up' | 'down' | 'archive' | 'rehab' }
  >({
    mutationFn: ({ card, kind }) => {
      if (kind === 'archive') return skillCardArchive(card.bankId, card.id);
      if (kind === 'rehab') return skillCardRehab(card.bankId, card.id);
      return skillCardFeedback(card.bankId, card.id, kind);
    },
    retry: false,
    onMutate: () => {
      setActionError('');
    },
    onSuccess: (result, variables) => {
      setDetail((prev: SkillCardView | null) =>
        prev !== null && prev.id === variables.card.id
          ? {
              ...prev,
              eta: result.eta,
              status: result.status,
              trialsAttempted: result.trialsAttempted,
              trialsPassed: result.trialsPassed,
            }
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: ['memory', 'skill-cards'] });
    },
    onError: (err: unknown) => {
      setActionError(getErrorMessage(err, '技能卡操作失败'));
    },
  });

  const restoreMutation = useMutation<
    SkillCardRestoreResult,
    unknown,
    { card: SkillCardView; version: number }
  >({
    mutationFn: ({ card, version }) =>
      skillCardRestore(card.bankId, card.id, version),
    retry: false,
    onSuccess: (result, variables) => {
      setRestoreConfirmOpen(false);
      setRestoreNote(`已还原到 v${result.restoredFrom}，当前版本 v${result.version}`);
      setRestoreVersion('');
      void queryClient.invalidateQueries({ queryKey: ['memory', 'skill-cards'] });
      void refreshDetail(variables.card);
    },
    onError: (err: unknown) => {
      setRestoreConfirmOpen(false);
      setActionError(getErrorMessage(err, '版本还原失败'));
    },
  });

  const items: SkillCardView[] = listQuery.data?.items ?? [];
  const total: number = listQuery.data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const counts: Record<SkillCardStatus, number> | null = countsQuery.data ?? null;
  const candidates: SkillCandidateView[] = candidatesQuery.data?.items ?? [];
  const pendingCount: number = candidatesQuery.data?.total ?? 0;
  const events: SkillEventItem[] = eventsQuery.data?.items ?? [];

  const listError: string = listQuery.isError
    ? getErrorMessage(listQuery.error, '加载技能卡列表失败')
    : '';
  const countsError: string = countsQuery.isError
    ? getErrorMessage(countsQuery.error, '加载状态计数失败')
    : '';

  const busy: boolean = actionMutation.isPending;
  const restoreBusy: boolean = restoreMutation.isPending;

  const parsedRestoreVersion: number = Number(restoreVersion);
  const restoreVersionValid: boolean =
    Number.isInteger(parsedRestoreVersion) && parsedRestoreVersion >= 1;

  const historyVersions: number[] = useMemo<number[]>(() => {
    if (detail === null) return [];
    return detail.contentHistory.map((entry) => entry.version);
  }, [detail]);

  const openDetail = (card: SkillCardView): void => {
    setDetail(card);
    setActionError('');
    setRestoreNote('');
    setRestoreVersion('');
  };

  const closeDetail = (): void => {
    setDetail(null);
    setActionError('');
    setRestoreNote('');
    setRestoreVersion('');
  };

  const applySearch = (): void => {
    setFilter({ q: keyword.trim(), page: 1 });
  };

  if (!banksLoading && !selectedBankId) {
    return (
      <PageShell title="技能卡" description="当前还没有可用的记忆库：先注册智能体，再回到这里查看技能卡。">
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          暂无记忆库。
        </div>
      </PageShell>
    );
  }

  const renderTableBody = () => {
    if (listError.length > 0) {
      return (
        <tr className="border-0">
          <td colSpan={6} className="py-6 text-center text-xs text-destructive">
            <span className="break-words">{listError}</span>
          </td>
        </tr>
      );
    }
    if (listQuery.isPending) return <TableSkeleton />;
    if (items.length === 0) {
      return (
        <tr className="border-0">
          <td colSpan={6} className="py-8 text-center text-xs text-muted-foreground">
            {q.length > 0 || status !== 'all'
              ? '当前筛选没有命中技能卡。'
              : '本库还没有技能卡：它们来自 retain 的 task episode 自动生成，积累几段任务轨迹后会出现。'}
          </td>
        </tr>
      );
    }
    return items.map((card: SkillCardView) => (
      <tr key={card.id} className="border-b border-border/60 last:border-0 hover:bg-accent/40">
        <td className="min-w-[200px] py-2.5 pr-3">
          <button
            type="button"
            onClick={() => openDetail(card)}
            className="block max-w-[280px] truncate text-left text-sm text-foreground hover:text-primary hover:underline"
            title={card.name}
            aria-label={`查看技能卡 ${card.name}`}
          >
            {card.name}
          </button>
          <span className="mt-0.5 block max-w-[280px] truncate font-mono text-xs text-muted-foreground">
            {card.id}
          </span>
        </td>
        <td className="py-2.5 pr-3">
          <SkillStatusBadge status={card.status} />
        </td>
        <td className="py-2.5 pr-3">
          <EtaMeter eta={card.eta} />
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-muted-foreground">
          {card.trialsPassed}/{card.trialsAttempted}
        </td>
        <td className="py-2.5 pr-3 font-mono text-xs text-muted-foreground">v{card.version}</td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs text-muted-foreground">
          {formatDateTime(card.updatedAt)}
        </td>
      </tr>
    ));
  };

  return (
    <PageShell
      title="技能卡"
      description={`${selectedBank?.name ?? '当前库'}的程序性记忆：把「怎么做」沉淀成可复用的卡，η 是可信度先验。`}
      actions={
        <Badge variant="outline" className="border-transparent bg-warning/15 text-warning">
          待评审候选 {pendingCount}
        </Badge>
      }
    >
      {/* 三态概览 */}
      <section
        className="grid gap-3 sm:grid-cols-3"
        data-ai-section-type="card-stat"
      >
        {SKILL_CARD_STATUSES.map((value: SkillCardStatus) => (
          <div key={value} className="bd-card rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {SKILL_CARD_STATUS_LABELS[value]}
              </span>
              <SkillStatusBadge status={value} />
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
              {counts !== null ? counts[value] : '—'}
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {STATUS_NOTES[value]}
            </p>
          </div>
        ))}
      </section>

      {countsError.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="min-w-0 break-words text-destructive">{countsError}</span>
          <Button variant="outline" size="sm" onClick={() => void countsQuery.refetch()}>
            重试
          </Button>
        </div>
      )}

      {/* 筛选 */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="v3-skill-status">状态</Label>
          <Select
            value={status}
            onValueChange={(value: string) => {
              if (isStatusFilter(value)) {
                setStatus(value);
                setFilter({ page: 1 });
              }
            }}
          >
            <SelectTrigger id="v3-skill-status" size="sm" className="w-40" aria-label="按状态筛选">
              <SelectValue placeholder="全部状态" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((value: StatusFilter) => (
                <SelectItem key={value} value={value}>
                  {value === 'all' ? '全部状态' : SKILL_CARD_STATUS_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="v3-skill-keyword">搜索</Label>
          <Input
            id="v3-skill-keyword"
            className="w-64"
            placeholder="卡名关键词，回车搜索"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applySearch();
            }}
          />
        </div>
        <Button variant="outline" size="sm" onClick={applySearch}>
          搜索
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setKeyword('');
            setFilter({ q: '', page: 1 });
          }}
        >
          清空
        </Button>
      </div>

      {/* 技能卡表格 */}
      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-medium text-foreground">技能卡</h2>
          <span className="font-mono text-xs text-muted-foreground">共 {total} 张</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                {['卡名', '状态', 'η', '试验次数', '版本', '更新时间'].map((label: string) => (
                  <th key={label} scope="col" className="py-2 pr-3 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{renderTableBody()}</tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-2">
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
      </section>

      {/* 候选池预览（真实候选，处理动作在库内技能视图） */}
      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-foreground">候选池</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              自动生成流程抽出的待评审草稿，接受 / 归并 / 驳回在库内技能视图里完成。
            </p>
          </div>
          <Button asChild variant="ghost" size="sm" className="gap-1">
            <Link to={bankHref(selectedBankId, 'skills')}>
              去技能视图处理
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
        </div>
        {candidatesQuery.isPending ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 3 }).map((_, index: number) => (
              <Skeleton key={index} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        ) : candidatesQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            <span className="min-w-0 break-words text-destructive">
              {getErrorMessage(candidatesQuery.error, '加载候选池失败')}
            </span>
            <Button variant="outline" size="sm" onClick={() => void candidatesQuery.refetch()}>
              重试
            </Button>
          </div>
        ) : candidates.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-background/40 px-4 py-6 text-center text-xs text-muted-foreground">
            当前没有待评审候选。
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {candidates.map((candidate: SkillCandidateView) => (
              <li
                key={candidate.id}
                className="flex flex-wrap items-center gap-2 py-2.5 text-sm"
              >
                <span className="min-w-0 flex-1 truncate" title={candidate.name}>
                  {candidate.name}
                </span>
                <Badge variant="outline">
                  {CLASSIFIER_LABELS[candidate.classifier.action] ??
                    candidate.classifier.action}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  {candidate.draft.steps.length} 步
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {formatDateTime(candidate.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 详情弹窗：步骤 / 参数 / 决策指引 / 版本还原 / 操作 / 事件时间线 */}
      <Dialog
        open={detail !== null}
        onOpenChange={(open: boolean) => {
          if (!open) closeDetail();
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          {detail && (
            <div className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2 break-words">
                  {detail.name}
                  <SkillStatusBadge status={detail.status} />
                  <span className="font-mono text-xs text-muted-foreground">
                    v{detail.version} · η {detail.eta.toFixed(2)}
                  </span>
                </DialogTitle>
                <DialogDescription className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs">{detail.id}</span>
                  <span className="text-xs">
                    试验 {detail.trialsAttempted} 次（通过 {detail.trialsPassed}）：来自技能实际调用上报
                  </span>
                  <span className="text-xs">
                    用户反馈 点赞 {detail.feedbackUp ?? 0} / 点踩 {detail.feedbackDown ?? 0}
                  </span>
                  <span className="text-xs">更新于 {toLocalTime(detail.updatedAt)}</span>
                </DialogDescription>
              </DialogHeader>

              {actionError.length > 0 && (
                <p className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {actionError}
                </p>
              )}
              {restoreNote.length > 0 && (
                <p className="rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-sm text-success">
                  {restoreNote}
                </p>
              )}

              {/* 操作 */}
              <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={busy}
                    title="η +0.10，并计入用户反馈（不计入试验）"
                    aria-label={`点赞 ${detail.name}，η 加 0.10`}
                    onClick={() =>
                      actionMutation.mutate({ card: detail, kind: 'up' })
                    }
                  >
                    <ThumbsUp className="h-4 w-4" aria-hidden />
                    点赞
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={busy}
                    title="η -0.10，并计入用户反馈（不计入试验）"
                    aria-label={`点踩 ${detail.name}，η 减 0.10`}
                    onClick={() =>
                      actionMutation.mutate({ card: detail, kind: 'down' })
                    }
                  >
                    <ThumbsDown className="h-4 w-4" aria-hidden />
                    点踩
                  </Button>
                {detail.status === 'archived' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={busy}
                    aria-label={`复健 ${detail.name}`}
                    onClick={() =>
                      actionMutation.mutate({ card: detail, kind: 'rehab' })
                    }
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden />
                    复健为候选
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-destructive"
                    disabled={busy}
                    aria-label={`归档 ${detail.name}`}
                    onClick={() =>
                      actionMutation.mutate({ card: detail, kind: 'archive' })
                    }
                  >
                    <Archive className="h-4 w-4" aria-hidden />
                    归档
                  </Button>
                )}
              </div>

              <p className="text-xs text-muted-foreground">
                点赞/点踩只调 η（每次 ±0.10）并计入「用户反馈」，不计入「试验」——试验只来自技能被实际调用后的 trial 上报。
              </p>

              {/* 执行步骤 */}
              <div className="flex flex-col gap-1.5">
                <SectionLabel>执行步骤</SectionLabel>
                {detail.procedure.length === 0 ? (
                  <span className="text-sm text-muted-foreground">这张卡没有结构化步骤。</span>
                ) : (
                  <ol className="flex flex-col gap-1.5">
                    {detail.procedure.map((step, index: number) => (
                      <li
                        key={`${detail.id}-step-${index}`}
                        className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-muted/20 px-3 py-2"
                      >
                        <span className="mt-0.5 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="min-w-0 break-words text-sm leading-5">
                          {step.step}
                          {step.detail && (
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {step.detail}
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* 参数 */}
              <div className="flex flex-col gap-1.5">
                <SectionLabel>参数</SectionLabel>
                {detail.parameters.length === 0 ? (
                  <span className="text-sm text-muted-foreground">无参数说明。</span>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {detail.parameters.map((param, index: number) => (
                      <li key={`${detail.id}-param-${index}`} className="text-sm">
                        <span className="font-mono text-xs text-foreground">{param.name}</span>
                        {param.description && (
                          <span className="text-muted-foreground"> — {param.description}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* 决策指引 */}
              <div className="flex flex-col gap-1.5">
                <SectionLabel>决策指引</SectionLabel>
                {detail.decisionGuidance === null ||
                (detail.decisionGuidance.preference.length === 0 &&
                  detail.decisionGuidance.antiPattern.length === 0) ? (
                  <span className="text-sm text-muted-foreground">没有记录决策偏好与反例。</span>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {detail.decisionGuidance.preference.map((text: string, index: number) => (
                      <span
                        key={`${detail.id}-pref-${index}`}
                        className="flex flex-wrap items-start gap-2 text-sm"
                      >
                        <Badge variant="outline" className="border-transparent bg-primary/15 text-primary">
                          偏好
                        </Badge>
                        <span className="min-w-0 break-words">{text}</span>
                      </span>
                    ))}
                    {detail.decisionGuidance.antiPattern.map((text: string, index: number) => (
                      <span
                        key={`${detail.id}-anti-${index}`}
                        className="flex flex-wrap items-start gap-2 text-sm"
                      >
                        <Badge variant="outline">反例</Badge>
                        <span className="min-w-0 break-words text-muted-foreground">{text}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* 版本历史还原 */}
              <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3">
                <SectionLabel>还原历史版本</SectionLabel>
                {historyVersions.length === 0 ? (
                  <span className="text-sm text-muted-foreground">
                    这张卡还没有历史前像（归并覆盖 / 修复 / 还原时才会留存）。
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {historyVersions.map((version: number) => (
                      <Button
                        key={`${detail.id}-history-${version}`}
                        variant="outline"
                        size="sm"
                        className="font-mono text-xs"
                        onClick={() => setRestoreVersion(String(version))}
                      >
                        v{version}
                      </Button>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="v3-restore-version">目标版本号</Label>
                    <Input
                      id="v3-restore-version"
                      className="w-32 font-mono"
                      type="number"
                      min={1}
                      placeholder="如 3"
                      value={restoreVersion}
                      onChange={(e) => setRestoreVersion(e.target.value)}
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!restoreVersionValid || restoreBusy}
                    onClick={() => {
                      setActionError('');
                      setRestoreConfirmOpen(true);
                    }}
                  >
                    还原
                  </Button>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  还原会把当前内容先存为前像、版本号 +1；η、试验次数、状态不重置。
                </p>
              </div>

              {/* 事件时间线 */}
              <div className="flex flex-col gap-1.5">
                <SectionLabel>事件时间线</SectionLabel>
                {eventsQuery.isPending ? (
                  <div className="flex flex-col gap-1.5">
                    {Array.from({ length: 3 }).map((_, index: number) => (
                      <Skeleton key={index} className="h-6 w-full" />
                    ))}
                  </div>
                ) : eventsQuery.isError ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-destructive">
                      {getErrorMessage(eventsQuery.error, '加载事件时间线失败')}
                    </span>
                    <Button variant="outline" size="sm" onClick={() => void eventsQuery.refetch()}>
                      重试
                    </Button>
                  </div>
                ) : events.length === 0 ? (
                  <span className="text-sm text-muted-foreground">还没有技能卡事件。</span>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {events.map((event: SkillEventItem) => (
                      <li
                        key={event.id}
                        className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
                      >
                        <Badge variant="secondary">
                          {SKILL_EVENT_TYPE_LABELS[event.eventType]}
                        </Badge>
                        <span className="font-mono text-xs">
                          {formatDateTime(event.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {events.length >= EVENTS_PAGE_SIZE && (
                  <span className="font-mono text-xs text-muted-foreground">
                    仅展示最近 {EVENTS_PAGE_SIZE} 条事件。
                  </span>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 还原二次确认 */}
      <AlertDialog open={restoreConfirmOpen} onOpenChange={setRestoreConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>还原到 v{restoreVersion}？</AlertDialogTitle>
            <AlertDialogDescription>
              当前内容会先存为历史前像，版本号加一；η、试验次数与状态保持不变。此操作会真实写入记忆库。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restoreBusy}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={restoreBusy || detail === null || !restoreVersionValid}
              onClick={() => {
                if (detail === null || !restoreVersionValid) return;
                restoreMutation.mutate({ card: detail, version: parsedRestoreVersion });
              }}
            >
              确认还原
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
};

export default BankSkillsPage;

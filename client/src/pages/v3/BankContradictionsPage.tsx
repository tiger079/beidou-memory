import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Scale, ScanSearch } from 'lucide-react';
import type {
  ContradictionAction,
  ContradictionPairStatus,
  ContradictionPairView,
  ContradictionResolveResult,
  ContradictionRunResult,
  PageResult,
} from '@shared/api.interface';
import {
  CONTRADICTION_PAIR_STATUS_LABELS,
  CONTRADICTION_PAIR_STATUSES,
  isContradictionPairStatus,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import DangerAction from '@client/src/components/memory/DangerAction';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  listContradictions,
  resolveContradiction,
  triggerContradictionScan,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { Skeleton } from '@client/src/components/ui/skeleton';

const PAGE_SIZE = 10;

type StatusFilter = 'all' | ContradictionPairStatus;

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: '全部状态' },
  ...CONTRADICTION_PAIR_STATUSES.map((status: ContradictionPairStatus) => ({
    value: status,
    label: CONTRADICTION_PAIR_STATUS_LABELS[status],
  })),
];

const STATUS_BADGE_VARIANT: Record<
  ContradictionPairStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  pending: 'destructive',
  keep_a: 'default',
  keep_b: 'default',
  dismissed: 'secondary',
};

const NETWORK_LABELS: Record<string, string> = {
  world_facts: '事实',
  experiences: '经验',
  observations: '观察',
  mental_models: '心智模型',
};

const networkLabel = (network: string): string => NETWORK_LABELS[network] ?? network;

interface DecisionTarget {
  pair: ContradictionPairView;
  action: ContradictionAction;
}

const DECISION_LABELS: Record<ContradictionAction, string> = {
  keep_a: '保留 A',
  keep_b: '保留 B',
  dismiss: '忽略',
};

interface PagerProps {
  page: number;
  pageSize: number;
  total: number;
  disabled?: boolean;
  onPageChange: (page: number) => void;
}

const Pager = ({ page, pageSize, total, disabled = false, onPageChange }: PagerProps) => {
  const totalPages: number = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
      <span className="font-mono">
        共 {total} 对，第 {page} / {totalPages} 页
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          上一页
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          下一页
        </Button>
      </div>
    </div>
  );
};

const PairSkeleton = () => (
  <div className="flex flex-col gap-3 p-4">
    {Array.from({ length: 3 }).map((_unused: unknown, index: number) => (
      <div key={index} className="flex flex-col gap-2 rounded-2xl border border-border p-4">
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    ))}
  </div>
);

interface SideBlockProps {
  side: 'A' | 'B';
  network: string;
  excerpt: string;
  id: string;
}

const SideBlock = ({ side, network, excerpt, id }: SideBlockProps) => (
  <div className="flex gap-2 rounded-xl border border-dashed border-border bg-background/40 p-3">
    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs font-semibold text-muted-foreground">
      {side}
    </span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{networkLabel(network)}</Badge>
        <span className="truncate font-mono text-xs text-muted-foreground" title={id}>
          {id}
        </span>
      </div>
      <p className="mt-1 break-words text-sm leading-relaxed text-foreground/90">{excerpt}</p>
    </div>
  </div>
);

const BankContradictionsPage = () => {
  const { selectedBank, selectedBankId } = useBanks();
  const queryClient = useQueryClient();

  const [page, setPage] = useState<number>(1);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [decisionTarget, setDecisionTarget] = useState<DecisionTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const bankReady: boolean = selectedBankId.length > 0;

  useEffect(() => {
    setPage(1);
    setStatus('all');
    setDecisionTarget(null);
    setNotice(null);
  }, [selectedBankId]);

  const listQuery = useQuery<PageResult<ContradictionPairView>>({
    queryKey: ['v3', 'contradictions', selectedBankId, page, status],
    enabled: bankReady,
    retry: false,
    queryFn: (): Promise<PageResult<ContradictionPairView>> =>
      listContradictions({
        bankId: selectedBankId,
        page,
        pageSize: PAGE_SIZE,
        status: status === 'all' ? undefined : status,
      }),
  });

  const items: ContradictionPairView[] = listQuery.data?.items ?? [];
  const total: number = listQuery.data?.total ?? 0;

  const scanMutation = useMutation<ContradictionRunResult, unknown, string>({
    mutationFn: (bankId: string): Promise<ContradictionRunResult> =>
      triggerContradictionScan(bankId),
    retry: false,
    onSuccess: (result: ContradictionRunResult) => {
      setNotice(
        result.skipped
          ? result.timedOut
            ? '巡检超时，本次未完成判定；稍后可重试。'
            : `候选池仅 ${result.candidatePool} 条，未达巡检门槛，本次跳过 LLM 判定。`
          : `巡检完成：候选池 ${result.candidatePool} 条，预筛 ${result.pairsPrescreened} 对，判定 ${result.pairsJudged} 对，新增矛盾 ${result.contradictionsFound} 对。`,
      );
      setPage(1);
      void queryClient.invalidateQueries({
        queryKey: ['v3', 'contradictions', selectedBankId],
      });
    },
    onError: (err: unknown) => {
      logger.error('v3 触发一致性巡检失败', err);
      setNotice(null);
    },
  });

  const resolveMutation = useMutation<
    ContradictionResolveResult,
    unknown,
    { id: string; action: ContradictionAction }
  >({
    mutationFn: (payload: { id: string; action: ContradictionAction }): Promise<ContradictionResolveResult> =>
      resolveContradiction(selectedBankId, payload.id, payload.action),
    retry: false,
    onSuccess: (result: ContradictionResolveResult) => {
      setDecisionTarget(null);
      setNotice(`裁决已生效，当前状态：${CONTRADICTION_PAIR_STATUS_LABELS[result.status]}。`);
      void queryClient.invalidateQueries({
        queryKey: ['v3', 'contradictions', selectedBankId],
      });
    },
    onError: (err: unknown) => {
      logger.error('v3 矛盾对裁决失败', err);
      setNotice(null);
    },
  });

  const loadError: string | null = listQuery.isError
    ? getErrorMessage(listQuery.error, '矛盾对列表加载失败。')
    : null;
  const scanError: string | null = scanMutation.isError
    ? getErrorMessage(scanMutation.error, '巡检触发失败，请稍后重试。')
    : null;

  const scanning: boolean = scanMutation.isPending;

  const handleScan = (): void => {
    if (!bankReady || scanning) return;
    setNotice(null);
    scanMutation.mutate(selectedBankId);
  };

  const openDecision = (pair: ContradictionPairView, action: ContradictionAction): void => {
    setNotice(null);
    setDecisionTarget({ pair, action });
  };

  const target: DecisionTarget | null = decisionTarget;
  const keepSide: boolean = target !== null && target.action !== 'dismiss';
  const replacedSide: 'A' | 'B' = target !== null && target.action === 'keep_a' ? 'B' : 'A';
  const replacedExcerpt: string =
    target === null
      ? ''
      : target.action === 'keep_a'
        ? target.pair.sideBExcerpt
        : target.pair.sideAExcerpt;

  return (
    <PageShell
      title="一致性巡检"
      description={`${selectedBank?.name ?? '当前库'}内互相冲突的陈述对，逐对人工裁决。`}
      icon={Scale}
    >
      {!bankReady ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          还没有选中的记忆库：先在顶部选择或注册一个库。
        </div>
      ) : (
        <>
          <div className="bd-card flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">状态筛选</span>
              <Select
                value={status}
                onValueChange={(value: string) => {
                  setStatus(
                    value !== 'all' && isContradictionPairStatus(value) ? value : 'all',
                  );
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-36" aria-label="按状态筛选矛盾对">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <span className="font-mono text-xs text-muted-foreground">共 {total} 对</span>
            <div className="ml-auto">
              <Button onClick={handleScan} disabled={scanning || !bankReady}>
                <ScanSearch className="h-4 w-4" aria-hidden />
                {scanning ? '巡检中…' : '立即巡检'}
              </Button>
            </div>
          </div>

          {scanError !== null && (
            <p role="alert" className="text-sm text-destructive">
              {scanError}
            </p>
          )}
          {notice !== null && (
            <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
              {notice}
            </p>
          )}
          {loadError !== null && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <span className="min-w-0 flex-1 break-words">{loadError}</span>
              <Button variant="outline" size="sm" onClick={() => void listQuery.refetch()}>
                重试
              </Button>
            </div>
          )}

          <Card className="overflow-hidden rounded-2xl p-0">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-base font-medium text-foreground">陈述对照</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                双方摘录与 LLM 判定理由均为落库快照，源记忆删除后仍可读。
              </p>
            </div>

            {listQuery.isPending ? (
              <PairSkeleton />
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-14 text-center">
                <CheckCheck className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="text-sm text-foreground">
                  {status === 'all' ? '尚无矛盾对，先运行巡检' : '当前筛选下没有矛盾对'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {status === 'all'
                    ? '巡检会对同库 90 天窗口内的事实做相似预筛，再交给模型判定是否互相冲突。'
                    : '可切回「全部状态」查看已裁决的对。'}
                </p>
              </div>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {items.map((pair: ContradictionPairView) => {
                  const resolving: boolean =
                    resolveMutation.isPending && resolveMutation.variables?.id === pair.id;
                  return (
                    <li key={pair.id} className="flex flex-col gap-3 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={STATUS_BADGE_VARIANT[pair.status]}>
                          {CONTRADICTION_PAIR_STATUS_LABELS[pair.status]}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          发现于 {formatDateTime(pair.createdAt)}
                        </span>
                        {pair.resolvedAt !== null && (
                          <span className="font-mono text-xs text-muted-foreground">
                            裁决于 {formatDateTime(pair.resolvedAt)}
                          </span>
                        )}
                      </div>

                      <div className="grid gap-2 lg:grid-cols-2">
                        <SideBlock
                          side="A"
                          network={pair.sideANetwork}
                          excerpt={pair.sideAExcerpt}
                          id={pair.sideAId}
                        />
                        <SideBlock
                          side="B"
                          network={pair.sideBNetwork}
                          excerpt={pair.sideBExcerpt}
                          id={pair.sideBId}
                        />
                      </div>

                      <div className="rounded-xl border border-border bg-background/40 p-3">
                        <span className="text-xs text-muted-foreground">模型判定理由</span>
                        <p className="mt-1 break-words text-sm leading-relaxed text-foreground/90">
                          {pair.llmReason !== null && pair.llmReason.length > 0
                            ? pair.llmReason
                            : '模型未给出理由。'}
                        </p>
                      </div>

                      {pair.status === 'pending' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={resolving}
                            onClick={() => openDecision(pair, 'keep_a')}
                          >
                            保留 A
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={resolving}
                            onClick={() => openDecision(pair, 'keep_b')}
                          >
                            保留 B
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={resolving}
                            onClick={() => openDecision(pair, 'dismiss')}
                          >
                            忽略
                          </Button>
                          {resolving && (
                            <span className="text-xs text-muted-foreground">提交中…</span>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">该对已裁决，如需复核请查看信念账本。</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {items.length > 0 && (
              <Pager
                page={page}
                pageSize={PAGE_SIZE}
                total={total}
                disabled={listQuery.isFetching}
                onPageChange={setPage}
              />
            )}
          </Card>

          <Card className="rounded-2xl">
            <CardContent className="p-4 text-xs leading-relaxed text-muted-foreground">
              裁决只记账不改写记忆：保留一侧会把另一侧写入信念账本（标记被取代），忽略仅标记为「非矛盾」。
            </CardContent>
          </Card>
        </>
      )}

      <DangerAction
        open={target !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDecisionTarget(null);
        }}
        title={
          target === null
            ? '确认裁决'
            : `确认${DECISION_LABELS[target.action]}？`
        }
        confirm={
          keepSide
            ? {
                kind: 'checkbox',
                label: `我确认：${replacedSide} 侧陈述将被标记为被取代并写入信念账本。`,
              }
            : { kind: 'none' }
        }
        impact={
          target === null ? null : (
            <>
              <p>
                {target.action === 'dismiss'
                  ? '忽略只把这一对标记为「非矛盾」，不改动任何记忆行。'
                  : `${replacedSide} 侧不会删除，只会在召回结果里透出「已被取代」。`}
              </p>
              {keepSide && (
                <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 px-3 py-2">
                  <span className="text-xs text-muted-foreground">
                    将被取代的 {replacedSide} 侧摘录
                  </span>
                  <p className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words text-sm text-foreground/90">
                    {replacedExcerpt}
                  </p>
                </div>
              )}
            </>
          )
        }
        confirmLabel={target === null ? '确认裁决' : DECISION_LABELS[target.action]}
        cancelLabel="取消"
        busyLabel="提交中…"
        errorFallback="裁决失败，请稍后重试。"
        onConfirm={async (): Promise<void> => {
          if (target === null) return;
          await resolveMutation.mutateAsync({ id: target.pair.id, action: target.action });
        }}
      />
    </PageShell>
  );
};

export default BankContradictionsPage;

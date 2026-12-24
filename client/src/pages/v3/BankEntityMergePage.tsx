import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, GitMerge, RefreshCw, RotateCcw } from 'lucide-react';
import type {
  EntityMergeCluster,
  EntityMergeDecisionItem,
  EntityMergeDecisionListResult,
  EntityMergeDecisionStatus,
  EntityMergeDismissReq,
  EntityMergeImpact,
  EntityMergeMemberEvidence,
  EntityMergePreviewCluster,
  EntityMergePreviewResult,
  EntityMergeRestoreResult,
  EntityMergeResult,
} from '@shared/api.interface';
import {
  ENTITY_MERGE_DECISION_STATUSES,
  ENTITY_MERGE_DECISION_STATUS_LABELS,
  ENTITY_MERGE_RISK_LABELS,
  ENTITY_MERGE_TIER_LABELS,
  isEntityMergeDecisionStatus,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import DangerAction from '@client/src/components/memory/DangerAction';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  dismissEntityMerge,
  getEntityMergeDetail,
  listEntityMergeDecisions,
  mergeEntities,
  previewEntityMerge,
  restoreEntityMerge,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card } from '@client/src/components/ui/card';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@client/src/components/ui/table';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';

const DECISION_PAGE_SIZE = 10;

const tierVariant = (
  tier: EntityMergePreviewCluster['tier'],
): 'default' | 'secondary' | 'destructive' | 'outline' => {
  if (tier === 'caution') return 'destructive';
  if (tier === 'writing') return 'secondary';
  return 'outline';
};

const InlineError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
    <span className="min-w-0 flex-1 break-words">{message}</span>
    <Button variant="outline" size="sm" onClick={onRetry}>
      重试
    </Button>
  </div>
);

const ClusterSkeleton = () => (
  <div className="flex flex-col gap-2">
    {Array.from({ length: 4 }).map((_unused: unknown, index: number) => (
      <div key={index} className="flex items-start gap-3 rounded-2xl border border-border p-4">
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
        <Skeleton className="h-8 w-20" />
      </div>
    ))}
  </div>
);

interface EvidenceProps {
  bankId: string;
  canonical: string;
  variants: string[];
}

const ImpactSummary = ({ impact }: { impact: EntityMergeImpact }) => (
  <div className="grid gap-2 rounded-xl border border-border bg-background/40 p-3 sm:grid-cols-2 lg:grid-cols-5">
    {[
      { label: '删除实体', value: impact.entitiesToDelete },
      { label: '改写关系', value: impact.relationsToRewrite },
      { label: '关系去重', value: impact.relationsToDedup },
      { label: '记忆重打标', value: impact.memoriesToRetag },
      { label: '合并后别名', value: impact.aliasesAfter },
    ].map((item) => (
      <div key={item.label} className="flex flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{item.label}</span>
        <span className="font-mono text-lg tabular-nums text-foreground">{item.value}</span>
      </div>
    ))}
  </div>
);

const MemberCard = ({ member, primary }: { member: EntityMergeMemberEvidence; primary: boolean }) => (
  <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3">
    <div className="flex flex-wrap items-center gap-2">
      <span className="break-words text-sm font-medium text-foreground">{member.name}</span>
      <Badge variant={primary ? 'default' : 'secondary'}>
        {primary ? '规范名' : '变体'}
      </Badge>
      <span className="font-mono text-xs text-muted-foreground">
        引用 {member.refCount} 次
      </span>
    </div>
    {member.aliases.length > 0 && (
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-muted-foreground">别名</span>
        {member.aliases.map((alias: string) => (
          <Badge key={alias} variant="outline">
            {alias}
          </Badge>
        ))}
      </div>
    )}
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">引用原文样本</span>
      {member.samples.length === 0 ? (
        <span className="text-xs text-muted-foreground">该实体暂无记忆引用。</span>
      ) : (
        member.samples.map((sample: { network: string; content: string }, index: number) => (
          <div
            key={`${sample.network}-${index}`}
            className="flex flex-col gap-0.5 rounded-lg border border-dashed border-border p-2"
          >
            <span className="font-mono text-xs text-muted-foreground">{sample.network}</span>
            <span className="break-words text-xs leading-relaxed text-foreground/90">
              {sample.content}
            </span>
          </div>
        ))
      )}
    </div>
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">关系边样本</span>
      {member.relations.length === 0 ? (
        <span className="text-xs text-muted-foreground">该实体暂无关系边。</span>
      ) : (
        member.relations.map(
          (relation: { direction: 'out' | 'in'; relation: string; peer: string }, index: number) => (
            <div
              key={`${relation.direction}-${relation.relation}-${relation.peer}-${index}`}
              className="flex flex-wrap items-center gap-1.5 font-mono text-xs"
            >
              <span aria-hidden className="text-primary">
                {relation.direction === 'out' ? '→' : '←'}
              </span>
              <span className="break-words text-foreground/90">{relation.relation}</span>
              <span className="break-words text-muted-foreground">{relation.peer}</span>
            </div>
          ),
        )
      )}
    </div>
  </div>
);

const ClusterEvidence = ({ bankId, canonical, variants }: EvidenceProps) => {
  const detailQuery = useQuery<EntityMergePreviewCluster>({
    queryKey: ['v3', 'entity-merge', 'detail', bankId, canonical, variants],
    retry: false,
    staleTime: 300000,
    queryFn: (): Promise<EntityMergePreviewCluster> =>
      getEntityMergeDetail(bankId, canonical, variants),
  });

  if (detailQuery.isPending) {
    return (
      <div className="grid gap-3 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_unused: unknown, index: number) => (
          <div key={index} className="flex flex-col gap-2 rounded-xl border border-border p-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-12 w-full" />
          </div>
        ))}
      </div>
    );
  }

  if (detailQuery.isError) {
    return (
      <InlineError
        message={getErrorMessage(detailQuery.error, '簇证据加载失败。')}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const members: EntityMergeMemberEvidence[] = detailQuery.data?.members ?? [];
  const impact: EntityMergeImpact | undefined = detailQuery.data?.impact;

  return (
    <div className="flex flex-col gap-3">
      {members.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          该簇没有可展示的成员证据。
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {members.map((member: EntityMergeMemberEvidence, index: number) => (
            <MemberCard key={member.name} member={member} primary={index === 0} />
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">合并影响预估（与合并实际改写同口径）</span>
        {impact === undefined ? (
          <p className="text-xs text-muted-foreground">未返回影响预估。</p>
        ) : (
          <ImpactSummary impact={impact} />
        )}
      </div>
    </div>
  );
};

interface PendingClustersProps {
  bankId: string;
}

const PendingClusters = ({ bankId }: PendingClustersProps) => {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState<EntityMergePreviewCluster | null>(null);
  const [dismissTarget, setDismissTarget] = useState<EntityMergePreviewCluster | null>(null);
  const [dismissReason, setDismissReason] = useState<string>('');
  const [dismissError, setDismissError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setExpanded(null);
    setMergeTarget(null);
    setDismissTarget(null);
    setDismissReason('');
    setDismissError(null);
    setNotice(null);
  }, [bankId]);

  const previewQuery = useQuery<EntityMergePreviewResult>({
    queryKey: ['v3', 'entity-merge', 'preview', bankId],
    enabled: bankId.length > 0,
    retry: false,
    queryFn: async (): Promise<EntityMergePreviewResult> => {
      const result: EntityMergePreviewResult = await previewEntityMerge(bankId);
      if (!Array.isArray(result.clusters)) {
        throw new Error('实体合并候选返回异常（可能未登录或无权限）');
      }
      return result;
    },
  });

  const mergeMutation = useMutation<EntityMergeResult, unknown, EntityMergeCluster[]>({
    mutationFn: (clusters: EntityMergeCluster[]): Promise<EntityMergeResult> =>
      mergeEntities({ bankId, clusters }),
    retry: false,
    onSuccess: (result: EntityMergeResult) => {
      setMergeTarget(null);
      setExpanded(null);
      setNotice(
        `合并完成：删除 ${result.entitiesMerged} 个变体实体，改写 ${result.relationsRewritten} 条关系，去重 ${result.relationsDeduped} 条，重打标 ${result.memoriesRetagged} 条记忆。`,
      );
      void queryClient.invalidateQueries({ queryKey: ['v3', 'entity-merge'] });
      void queryClient.invalidateQueries({ queryKey: ['memory', 'entities'] });
    },
    onError: (err: unknown) => {
      logger.error('v3 实体合并失败', err);
      setNotice(null);
    },
  });

  const dismissMutation = useMutation<EntityMergeDecisionItem, unknown, EntityMergeDismissReq>({
    mutationFn: (payload: EntityMergeDismissReq): Promise<EntityMergeDecisionItem> =>
      dismissEntityMerge(payload),
    retry: false,
    onSuccess: (result: EntityMergeDecisionItem) => {
      setDismissTarget(null);
      setDismissReason('');
      setDismissError(null);
      setNotice(`已标记「${result.canonical}」不是同一实体，后续预览不再入队。`);
      void queryClient.invalidateQueries({ queryKey: ['v3', 'entity-merge'] });
    },
    onError: (err: unknown) => {
      logger.error('v3 实体合并否决失败', err);
      setDismissError(getErrorMessage(err, '忽略了失败，请稍后重试。'));
    },
  });

  const clusters: EntityMergePreviewCluster[] = previewQuery.data?.clusters ?? [];
  const previewError: string | null = previewQuery.isError
    ? getErrorMessage(previewQuery.error, '实体合并候选加载失败。')
    : null;

  const handleDismissConfirm = async (): Promise<void> => {
    if (dismissTarget === null) return;
    setDismissError(null);
    try {
      await dismissMutation.mutateAsync({
        bankId,
        canonical: dismissTarget.canonical,
        variants: dismissTarget.variants,
        reason: dismissReason.trim().length > 0 ? dismissReason.trim() : undefined,
      });
    } catch (err) {
      logger.error('v3 实体合并否决失败', err);
      setDismissError(getErrorMessage(err, '忽略了失败，请稍后重试。'));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {notice !== null && (
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {previewError !== null && (
        <InlineError message={previewError} onRetry={() => void previewQuery.refetch()} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2">
        <p className="text-xs text-muted-foreground">
          候选簇由本页实时聚类产生（实体名归一 + 剔装饰词/类别词 + union-find），不是定时任务、也不写入任何数据；已否决的簇不会重复出现，可在「已裁决」查看。
        </p>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => void previewQuery.refetch()}
          disabled={previewQuery.isFetching}
          aria-label="扫描实体变体簇"
        >
          <RefreshCw
            className={previewQuery.isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
            aria-hidden
          />
          {previewQuery.isFetching ? '扫描中' : '扫描候选簇'}
        </Button>
      </div>
      {previewQuery.isPending ? (
        <ClusterSkeleton />
      ) : clusters.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card/40 px-4 py-14 text-center">
          <GitMerge className="h-8 w-8 text-muted-foreground" aria-hidden />
          <p className="text-sm text-foreground">当前没有待处理的合并簇</p>
          <p className="text-xs text-muted-foreground">
            写入期实体只做精确匹配，变体靠人工在此确认。新库或刚合并完的库常见此状态——点上方「扫描候选簇」可重新计算。
          </p>
        </div>
      ) : (
        <>
          <p className="font-mono text-xs text-muted-foreground">
            候选 {clusters.length} 簇，已否决 {(previewQuery.data?.dismissedCount ?? 0)} 簇，
            技能卡名豁免 {(previewQuery.data?.exemptSkillNames ?? 0)} 个
          </p>
          <ul className="flex flex-col gap-3">
            {clusters.map((cluster: EntityMergePreviewCluster) => {
              const open: boolean = expanded === cluster.canonical;
              return (
                <li
                  key={cluster.canonical}
                  className="bd-card flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-medium text-foreground">
                          {cluster.canonical}
                        </span>
                        <Badge variant={tierVariant(cluster.tier)}>
                          {ENTITY_MERGE_TIER_LABELS[cluster.tier]}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          {cluster.variants.length} 个变体
                        </span>
                        <span className="font-mono text-xs text-primary">
                          影响 {cluster.affectedRows} 行
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-xs text-muted-foreground">变体</span>
                        {cluster.variants.map((variant: string) => (
                          <Badge key={variant} variant="outline">
                            {variant}
                          </Badge>
                        ))}
                      </div>
                      {cluster.risks.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-xs text-muted-foreground">风险</span>
                          {cluster.risks.map((risk) => (
                            <Badge key={risk} variant="outline" className="text-destructive">
                              {ENTITY_MERGE_RISK_LABELS[risk]}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={open}
                        aria-label={open ? '收起成员证据' : '展开成员证据'}
                        onClick={() =>
                          setExpanded((prev: string | null) =>
                            prev === cluster.canonical ? null : cluster.canonical,
                          )
                        }
                      >
                        {open ? (
                          <ChevronUp className="h-4 w-4" aria-hidden />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden />
                        )}
                        证据
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setNotice(null);
                          setMergeTarget(cluster);
                        }}
                      >
                        合并
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setNotice(null);
                          setDismissError(null);
                          setDismissReason('');
                          setDismissTarget(cluster);
                        }}
                      >
                        忽略
                      </Button>
                    </div>
                  </div>
                  {open && (
                    <ClusterEvidence
                      bankId={bankId}
                      canonical={cluster.canonical}
                      variants={cluster.variants}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <DangerAction
        open={mergeTarget !== null}
        onOpenChange={(next: boolean) => {
          if (!next) setMergeTarget(null);
        }}
        title={
          mergeTarget === null ? '确认合并' : `确认把变体并回「${mergeTarget.canonical}」？`
        }
        impact={
          mergeTarget === null ? null : (
            <>
              <p>
                合并会删除变体实体行，把这些名称写入规范名的别名，并改写三网络记忆的实体标记与关系端点。
                影响约 {mergeTarget.affectedRows} 行。
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                变体：{mergeTarget.variants.join(' / ')}
              </p>
              <p>误合并可在「已裁决」里按前像还原，但前像不完整时不可还原。</p>
            </>
          )
        }
        confirm={{
          kind: 'typeName',
          expected: mergeTarget?.canonical ?? '',
          prompt: '请输入规范名以确认合并',
          mismatch: '与规范名不一致，无法执行',
        }}
        confirmLabel="合并"
        cancelLabel="取消"
        busyLabel="合并中…"
        errorFallback="合并失败，请稍后重试。"
        onConfirm={async (): Promise<void> => {
          if (mergeTarget === null) return;
          await mergeMutation.mutateAsync([
            { canonical: mergeTarget.canonical, variants: mergeTarget.variants },
          ]);
        }}
      />

      <AlertDialog
        open={dismissTarget !== null}
        onOpenChange={(next: boolean) => {
          if (!next) {
            setDismissTarget(null);
            setDismissError(null);
          }
        }}
      >
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              {dismissTarget === null
                ? '确认忽略'
                : `确认「${dismissTarget.canonical}」不是同一实体？`}
            </AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              忽略会留下裁决记录，并让这簇不再出现在后续预览里；不会删除或改写任何实体数据。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="v3-entity-dismiss-reason" className="font-normal">
              理由（可选）
            </Label>
            <Input
              id="v3-entity-dismiss-reason"
              value={dismissReason}
              maxLength={200}
              placeholder="例如：型号不同，确实是两台设备"
              disabled={dismissMutation.isPending}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setDismissReason(event.target.value)
              }
            />
          </div>
          {dismissError !== null && (
            <p role="alert" className="break-words text-sm text-destructive">
              {dismissError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={dismissMutation.isPending}>取消</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={dismissMutation.isPending}
              onClick={() => void handleDismissConfirm()}
            >
              {dismissMutation.isPending ? '提交中…' : '忽略'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

interface DecisionListProps {
  bankId: string;
}

const DecisionList = ({ bankId }: DecisionListProps) => {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'all' | EntityMergeDecisionStatus>('all');
  const [page, setPage] = useState<number>(1);
  const [restoreTarget, setRestoreTarget] = useState<EntityMergeDecisionItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
    setStatus('all');
    setRestoreTarget(null);
    setNotice(null);
  }, [bankId]);

  const decisionsQuery = useQuery<EntityMergeDecisionListResult>({
    queryKey: ['v3', 'entity-merge', 'decisions', bankId, status, page],
    enabled: bankId.length > 0,
    retry: false,
    queryFn: (): Promise<EntityMergeDecisionListResult> =>
      listEntityMergeDecisions(
        bankId,
        status === 'all' ? undefined : status,
        page,
        DECISION_PAGE_SIZE,
      ),
  });

  const restoreMutation = useMutation<EntityMergeRestoreResult, unknown, string>({
    mutationFn: (decisionId: string): Promise<EntityMergeRestoreResult> =>
      restoreEntityMerge(bankId, decisionId),
    retry: false,
    onSuccess: (result: EntityMergeRestoreResult) => {
      setRestoreTarget(null);
      setNotice(
        `已按前像还原：恢复 ${result.entitiesRestored} 个实体、${result.relationsRestored} 条关系、${result.memoriesRestored} 条记忆标记。`,
      );
      void queryClient.invalidateQueries({ queryKey: ['v3', 'entity-merge'] });
      void queryClient.invalidateQueries({ queryKey: ['memory', 'entities'] });
    },
    onError: (err: unknown) => {
      logger.error('v3 实体合并还原失败', err);
      setNotice(null);
    },
  });

  const items: EntityMergeDecisionItem[] = decisionsQuery.data?.items ?? [];
  const total: number = decisionsQuery.data?.total ?? 0;
  const totalPages: number = Math.max(1, Math.ceil(total / DECISION_PAGE_SIZE));

  const loadError: string | null = decisionsQuery.isError
    ? getErrorMessage(decisionsQuery.error, '裁决记录加载失败。')
    : null;

  const restoreBlockedReason = (item: EntityMergeDecisionItem): string | null => {
    if (item.status === 'restored') return '已还原，无需重复还原';
    if (!item.preimageComplete) return '前像不完整（超限截断），无法还原';
    if (!item.canRestore) return '当前不可还原';
    return null;
  };

  return (
    <div className="flex flex-col gap-3">
      {notice !== null && (
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">状态筛选</span>
          <Select
            value={status}
            onValueChange={(value: string) => {
              setStatus(
                value !== 'all' && isEntityMergeDecisionStatus(value) ? value : 'all',
              );
              setPage(1);
            }}
          >
            <SelectTrigger className="w-36" aria-label="按状态筛选裁决记录">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              {ENTITY_MERGE_DECISION_STATUSES.map((item: EntityMergeDecisionStatus) => (
                <SelectItem key={item} value={item}>
                  {ENTITY_MERGE_DECISION_STATUS_LABELS[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="font-mono text-xs text-muted-foreground">共 {total} 条</span>
      </div>

      {loadError !== null && (
        <InlineError message={loadError} onRetry={() => void decisionsQuery.refetch()} />
      )}

      <Card className="overflow-hidden rounded-2xl p-0">
        {decisionsQuery.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 4 }).map((_unused: unknown, index: number) => (
              <Skeleton key={index} className="h-10 w-full rounded-xl" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="px-4 py-14 text-center text-sm text-muted-foreground">
            还没有裁决记录：合并或忽略一簇后，这里会留下可追溯的记录。
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>规范名</TableHead>
                  <TableHead>变体</TableHead>
                  <TableHead className="w-[100px]">状态</TableHead>
                  <TableHead className="w-[160px]">时间</TableHead>
                  <TableHead>理由</TableHead>
                  <TableHead className="w-[190px]">还原</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item: EntityMergeDecisionItem) => {
                  const blocked: string | null = restoreBlockedReason(item);
                  return (
                    <TableRow key={item.id}>
                      <TableCell className="max-w-[200px]">
                        <span className="break-words text-sm font-medium">{item.canonical}</span>
                      </TableCell>
                      <TableCell className="max-w-[220px] font-mono text-xs text-muted-foreground">
                        <span className="break-words">
                          {item.variants.length > 0 ? item.variants.join(' / ') : '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={item.status === 'merged' ? 'default' : 'secondary'}
                        >
                          {ENTITY_MERGE_DECISION_STATUS_LABELS[item.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {formatDateTime(item.resolvedAt)}
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <span className="break-words text-xs text-muted-foreground">
                          {item.reason !== null && item.reason.length > 0 ? item.reason : '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={blocked !== null || restoreMutation.isPending}
                            onClick={() => {
                              setNotice(null);
                              setRestoreTarget(item);
                            }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                            还原
                          </Button>
                          {blocked !== null && (
                            <span className="text-xs text-muted-foreground">{blocked}</span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span className="font-mono">
              第 {page} / {totalPages} 页
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || decisionsQuery.isFetching}
                onClick={() => setPage((prev: number) => prev - 1)}
              >
                上一页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages || decisionsQuery.isFetching}
                onClick={() => setPage((prev: number) => prev + 1)}
              >
                下一页
              </Button>
            </div>
          </div>
        )}
      </Card>

      <DangerAction
        open={restoreTarget !== null}
        onOpenChange={(next: boolean) => {
          if (!next) setRestoreTarget(null);
        }}
        title={
          restoreTarget === null
            ? '确认还原'
            : `确认按前像还原「${restoreTarget.canonical}」？`
        }
        impact={
          restoreTarget === null ? null : (
            <>
              <p>
                还原会重插被删除的变体实体、恢复被改写的关系端点与记忆实体标记，并把该条裁决标记为已还原。
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                变体：{restoreTarget.variants.length > 0 ? restoreTarget.variants.join(' / ') : '—'}
              </p>
            </>
          )
        }
        confirm={{ kind: 'none' }}
        confirmLabel="还原"
        cancelLabel="取消"
        busyLabel="还原中…"
        errorFallback="还原失败，请稍后重试。"
        onConfirm={async (): Promise<void> => {
          if (restoreTarget === null) return;
          await restoreMutation.mutateAsync(restoreTarget.id);
        }}
      />
    </div>
  );
};

const BankEntityMergePage = () => {
  const { selectedBank, selectedBankId } = useBanks();
  const [tab, setTab] = useState<'pending' | 'decisions'>('pending');

  const bankReady: boolean = selectedBankId.length > 0;

  useEffect(() => {
    setTab('pending');
  }, [selectedBankId]);

  return (
    <PageShell
      title="实体合并"
      description={`${selectedBank?.name ?? '当前库'}内的实体变体簇：先看证据，再逐簇合并或忽略。`}
      icon={GitMerge}
    >
      {!bankReady ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-sm text-muted-foreground">
          还没有选中的记忆库：先在顶部选择或注册一个库。
        </div>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(value: string) => {
            if (value === 'pending' || value === 'decisions') setTab(value);
          }}
          className="flex flex-col gap-4"
        >
          <TabsList className="w-fit">
            <TabsTrigger value="pending">待处理簇</TabsTrigger>
            <TabsTrigger value="decisions">已裁决</TabsTrigger>
          </TabsList>
          <TabsContent value="pending">
            <PendingClusters bankId={selectedBankId} />
          </TabsContent>
          <TabsContent value="decisions">
            <DecisionList bankId={selectedBankId} />
          </TabsContent>
        </Tabs>
      )}
    </PageShell>
  );
};

export default BankEntityMergePage;

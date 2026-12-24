import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArchiveRestore, ThumbsDown, ThumbsUp, Zap } from 'lucide-react';
import { Table, TableColumnsType } from '@client/src/platform/table';
import { toast } from 'sonner';
import type {
  SkillCardStatus,
  SkillCardView,
  SkillEventItem,
  SkillVerificationItem,
} from '@shared/api.interface';
import { SKILL_CARD_STATUSES } from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import {
  getSkillCardStatusCounts,
  listSkillCardEvents,
  listSkillCards,
  skillCardArchive,
  skillCardFeedback,
  skillCardRehab,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { toLocalTime } from '@client/src/utils/format';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { logger } from '@client/src/platform/logger';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { Label } from '@client/src/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import SkillCardHistorySection from '@client/src/pages/memory/skill-card-history';
import CandidatesPanel from '@client/src/pages/memory/skill-candidates/CandidatesPanel';
import { usePendingCandidateCount } from '@client/src/pages/memory/skill-candidates/use-candidates';

const PAGE_SIZE = 10;
/** 事件时间线只取第 1 页，达到该条数时需显式标注截断 */
const EVENTS_PAGE_SIZE = 50;

const STATUS_BADGE_VARIANT: Record<SkillCardStatus, 'default' | 'secondary' | 'outline'> = {
  candidate: 'outline',
  active: 'default',
  archived: 'secondary',
};

type StatusFilter = 'all' | SkillCardStatus;

type SkillAction = 'up' | 'down' | 'archive' | 'rehab';

const STATUS_OPTIONS: { value: StatusFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'allStatuses' },
  ...SKILL_CARD_STATUSES.map((s: SkillCardStatus) => ({
    value: s,
    labelKey: `status.${s}`,
  })),
];

/** 自动生成信息：字段全缺省时整块不渲染（人工上报的旧卡详情零变化） */
const hasAutoGenFields = (card: SkillCardView): boolean =>
  (card.origin !== undefined && card.origin !== 'manual') ||
  (card.trigger !== undefined && card.trigger.length > 0) ||
  (card.preconditions !== undefined && card.preconditions.length > 0) ||
  (card.verification !== undefined && card.verification.length > 0) ||
  (card.invalidators !== undefined && card.invalidators.length > 0) ||
  Boolean(card.supersededBy);

const SkillCardListSkeleton = () => (
  <div className="flex flex-col gap-3">
    {Array.from({ length: 5 }).map((_: unknown, i: number) => (
      <div key={i} className="flex items-center gap-4 rounded-xl border p-4">
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3 w-20" />
        </div>
        <Skeleton className="h-5 w-16 rounded-md" />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-8" />
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-20 rounded-md" />
      </div>
    ))}
  </div>
);

const SkillCardsPage = () => {
  const { selectedBankId } = useBanks();
  const { t } = useTranslation('skillCards');
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'cards' | 'candidates'>('cards');

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');

  const [detail, setDetail] = useState<SkillCardView | null>(null);
  const [actionPendingId, setActionPendingId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<SkillAction | null>(null);
  const actionLockRef = useRef(false);

  useEffect(() => {
    setPage(1);
    setStatus('all');
    setKeyword('');
    setAppliedKeyword('');
  }, [selectedBankId]);

  const listQuery = useQuery({
    queryKey: ['memory', 'skill-cards', selectedBankId, page, status, appliedKeyword],
    queryFn: () =>
      listSkillCards({
        bankId: selectedBankId,
        page,
        pageSize: PAGE_SIZE,
        status: status === 'all' ? undefined : status,
        keyword: appliedKeyword.length > 0 ? appliedKeyword : undefined,
      }),
    enabled: selectedBankId.length > 0,
  });

  const countsQuery = useQuery({
    queryKey: ['memory', 'skill-cards', 'status-counts', selectedBankId],
    queryFn: () => getSkillCardStatusCounts(selectedBankId),
    enabled: selectedBankId.length > 0,
  });

  const pendingCountQuery = usePendingCandidateCount(selectedBankId);
  const pendingCount: number = pendingCountQuery.data ?? 0;

  const detailBankId: string = detail?.bankId ?? '';
  const detailId: string = detail?.id ?? '';

  const eventsQuery = useQuery({
    queryKey: ['memory', 'skill-cards', 'events', detailBankId, detailId],
    queryFn: () => listSkillCardEvents(detailBankId, detailId, 1, EVENTS_PAGE_SIZE),
    enabled: detail !== null,
  });

  const items: SkillCardView[] = listQuery.data?.items ?? [];
  const total: number = listQuery.data?.total ?? 0;
  const counts: Record<SkillCardStatus, number> | null = countsQuery.data ?? null;
  const loading: boolean = listQuery.isFetching;
  const error: string | null = listQuery.isError
    ? getErrorMessage(listQuery.error, t('listLoadFailed'))
    : null;
  const detailEvents: SkillEventItem[] = eventsQuery.data?.items ?? [];
  const eventsLoading: boolean = detail !== null && eventsQuery.isLoading;

  useEffect(() => {
    if (!eventsQuery.isError) return;
    logger.error('加载技能卡事件失败', eventsQuery.error);
    toast.error(getErrorMessage(eventsQuery.error, t('eventsLoadFailed')));
  }, [eventsQuery.isError, eventsQuery.error, t]);

  const openDetail = (card: SkillCardView): void => {
    setDetail(card);
  };

  /** 还原成功后刷新列表/计数/事件，并把详情弹窗切到最新快照（版本号变化可见） */
  const handleHistoryRestored = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['memory', 'skill-cards'] });
    if (detail === null) return;
    const targetId: string = detail.id;
    const targetBankId: string = detail.bankId;
    const targetName: string = detail.name;
    try {
      const refreshed = await listSkillCards({
        bankId: targetBankId,
        page: 1,
        pageSize: EVENTS_PAGE_SIZE,
        keyword: targetName,
      });
      const found: SkillCardView | undefined = refreshed.items.find(
        (card: SkillCardView) => card.id === targetId,
      );
      if (found) setDetail(found);
    } catch (err) {
      logger.error('刷新技能卡详情失败', err);
    }
  };

  const runAction = async (card: SkillCardView, action: SkillAction): Promise<void> => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setActionPendingId(card.id);
    setPendingAction(action);
    try {
      const result =
        action === 'archive'
          ? await skillCardArchive(card.bankId, card.id)
          : action === 'rehab'
            ? await skillCardRehab(card.bankId, card.id)
            : await skillCardFeedback(card.bankId, card.id, action);
      toast.success(
        t('actionSuccess', {
          name: card.name,
          eta: result.eta.toFixed(2),
          status: t(`status.${result.status}`),
          passed: result.trialsPassed,
          attempted: result.trialsAttempted,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: ['memory', 'skill-cards'] });
      if (detail !== null && detail.id === card.id) {
        setDetail({ ...detail, eta: result.eta, status: result.status });
      }
    } catch (err) {
      logger.error('技能卡操作失败', err);
      toast.error(getErrorMessage(err, t('actionFailed')));
    } finally {
      actionLockRef.current = false;
      setActionPendingId(null);
      setPendingAction(null);
    }
  };

  const columns: TableColumnsType<SkillCardView> = [
    {
      title: t('columns.name'),
      dataIndex: 'name',
      key: 'name',
      fixed: 'left',
      width: 180,
      render: (name: string) => (
        <span className="font-medium break-words">{name}</span>
      ),
    },
    {
      title: t('columns.status'),
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (s: SkillCardStatus) => (
        <Badge variant={STATUS_BADGE_VARIANT[s]}>{t(`status.${s}`)}</Badge>
      ),
    },
    {
      title: <span title={t('columns.etaTitle')}>{t('columns.eta')}</span>,
      dataIndex: 'eta',
      key: 'eta',
      width: 90,
      render: (eta: number) => (
        <span className="font-mono text-xs">{eta.toFixed(2)}</span>
      ),
    },
    {
      title: t('columns.trials'),
      key: 'trials',
      width: 70,
      render: (_: unknown, record: SkillCardView) => (
        <span className="font-mono text-xs">
          {record.trialsPassed}/{record.trialsAttempted}
        </span>
      ),
    },
    {
      title: t('columns.procedureCount'),
      key: 'procedureCount',
      width: 70,
      render: (_: unknown, record: SkillCardView) => (
        <span className="font-mono text-xs">{record.procedure.length}</span>
      ),
    },
    {
      title: t('columns.version'),
      dataIndex: 'version',
      key: 'version',
      width: 60,
      render: (v: number) => <span className="font-mono text-xs">v{v}</span>,
    },
    {
      title: t('columns.lastUsed'),
      dataIndex: 'lastUsedAt',
      key: 'lastUsedAt',
      width: 150,
      render: (iso: string | null) => (
        <span className="text-xs text-muted-foreground">{toLocalTime(iso)}</span>
      ),
    },
    {
      title: t('columns.createdAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 150,
      render: (iso: string) => (
        <span className="text-xs text-muted-foreground">{toLocalTime(iso)}</span>
      ),
    },
    {
      title: t('columns.action'),
      key: 'action',
      fixed: 'right',
      width: 240,
      render: (_: unknown, record: SkillCardView) => {
        const busy: boolean = actionPendingId === record.id;
        const actionDisabled: boolean = actionPendingId !== null;
        return (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void openDetail(record)}
              aria-label={t('viewAria', { name: record.name })}
            >
              {t('view')}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('upvoteAria', { name: record.name })}
              onClick={() => void runAction(record, 'up')}
              disabled={actionDisabled}
            >
              <ThumbsUp
                className={busy && pendingAction === 'up' ? 'h-4 w-4 opacity-40' : 'h-4 w-4'}
              />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('downvoteAria', { name: record.name })}
              onClick={() => void runAction(record, 'down')}
              disabled={actionDisabled}
            >
              <ThumbsDown
                className={busy && pendingAction === 'down' ? 'h-4 w-4 opacity-40' : 'h-4 w-4'}
              />
            </Button>
            {record.status === 'archived' ? (
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('rehabAria', { name: record.name })}
                onClick={() => void runAction(record, 'rehab')}
                disabled={actionDisabled}
              >
                {busy && pendingAction === 'rehab' ? t('rehabbing') : t('rehab')}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('archiveAria', { name: record.name })}
                onClick={() => void runAction(record, 'archive')}
                disabled={actionDisabled}
              >
                <ArchiveRestore
                  className={
                    busy && pendingAction === 'archive' ? 'h-4 w-4 opacity-40' : 'h-4 w-4'
                  }
                />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Zap}
    >
      <Tabs
        value={tab}
        onValueChange={(v: string) => setTab(v === 'candidates' ? 'candidates' : 'cards')}
        className="gap-4"
      >
        <TabsList>
          <TabsTrigger value="cards">{t('tabs.cards')}</TabsTrigger>
          <TabsTrigger value="candidates" className="gap-1.5">
            {t('tabs.candidates')}
            {pendingCount > 0 && (
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                {pendingCount}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="cards" className="flex flex-col gap-5">
      {/* 状态统计 */}
      <Card className="rounded-3xl" data-ai-section-type="card-stat">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('statusOverview')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-6">
          {(SKILL_CARD_STATUSES as readonly SkillCardStatus[]).map((s) => (
            <div key={s} className="flex flex-col gap-1">
              <span className="font-mono text-2xl font-semibold text-foreground">
                {counts ? counts[s] : '—'}
              </span>
              <span className="text-xs text-muted-foreground">
                {t(`status.${s}`)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* 过滤区 */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="skill-status">{t('common:status')}</Label>
          <Select
            value={status}
            onValueChange={(v: string) => {
              setPage(1);
              setStatus(v as StatusFilter);
            }}
          >
            <SelectTrigger id="skill-status" className="w-40">
              <SelectValue placeholder={t('allStatuses')} />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="skill-keyword">{t('keyword')}</Label>
          <Input
            id="skill-keyword"
            className="w-64"
            placeholder={t('keywordPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                setAppliedKeyword(keyword.trim());
              }
            }}
          />
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setPage(1);
            setAppliedKeyword(keyword.trim());
          }}
        >
          {t('common:search')}
        </Button>
      </div>

      {/* 技能卡表格 */}
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">
            {t('tabs.cards')}{' '}
            <span className="font-mono text-xs text-muted-foreground">
              {t('cardsCount', { count: total })}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {error ? (
            <div className="flex flex-col items-start gap-2 py-6 text-sm text-destructive">
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={() => void listQuery.refetch()}>
                {t('common:retry')}
              </Button>
            </div>
          ) : listQuery.isLoading ? (
            <SkillCardListSkeleton />
          ) : (
            <Table
              columns={columns}
              dataSource={items}
              loading={loading}
              rowKey="id"
              scroll={{ x: 1090, y: 500 }}
              pagination={{
                current: page,
                pageSize: PAGE_SIZE,
                total,
                onChange: (p: number) => setPage(p),
              }}
              locale={{ emptyText: selectedBankId ? t('cardsEmpty') : t('selectBankFirst') }}
            />
          )}
        </CardContent>
      </Card>
        </TabsContent>

        <TabsContent value="candidates">
          <CandidatesPanel />
        </TabsContent>
      </Tabs>

      {/* 详情弹窗（只读）：调用指引 / 步骤 / 参数 / 示例 / 决策偏好 + 事件时间线 */}
      <Dialog open={detail !== null} onOpenChange={(open: boolean) => !open && setDetail(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          {detail && (
            <div className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 break-words">
                  {detail.name}
                  <Badge variant={STATUS_BADGE_VARIANT[detail.status]}>
                    {t(`status.${detail.status}`)}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground">
                    {t('versionEta', {
                      version: detail.version,
                      eta: detail.eta.toFixed(2),
                    })}
                  </span>
                </DialogTitle>
                <DialogDescription>
                  {t('detailReadonly')}
                </DialogDescription>
              </DialogHeader>

              {detail.invocationGuide && (
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {t('section.invocationGuide')}
                  </span>
                  <p className="whitespace-pre-wrap text-sm">{detail.invocationGuide}</p>
                </div>
              )}

              {detail.procedure.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {t('section.steps')}
                  </span>
                  <ol className="flex flex-col gap-1.5">
                    {detail.procedure.map((step, idx: number) => (
                      <li key={`${detail.id}-step-${idx}`} className="text-sm">
                        <span className="font-mono text-xs text-muted-foreground">
                          {idx + 1}.
                        </span>{' '}
                        {step.step}
                        {step.detail && (
                          <span className="block pl-4 text-xs text-muted-foreground">
                            {step.detail}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {detail.parameters.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {t('section.parameters')}
                  </span>
                  <ul className="flex flex-col gap-1">
                    {detail.parameters.map((param, idx: number) => (
                      <li key={`${detail.id}-param-${idx}`} className="text-sm">
                        <span className="font-mono text-xs text-foreground">{param.name}</span>
                        {param.description && (
                          <span className="text-muted-foreground"> — {param.description}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detail.examples.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {t('section.examples')}
                  </span>
                  <ul className="flex flex-col gap-1">
                    {detail.examples.map((example, idx: number) => (
                      <li
                        key={`${detail.id}-example-${idx}`}
                        className="whitespace-pre-wrap break-words text-sm text-muted-foreground"
                      >
                        {typeof example === 'string'
                          ? example
                          : JSON.stringify(example)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detail.decisionGuidance && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {t('section.decisionPreference')}
                  </span>
                  <div className="flex flex-col gap-1">
                    {detail.decisionGuidance.preference.map((p: string, idx: number) => (
                      <span key={`${detail.id}-pref-${idx}`} className="text-sm">
                        <Badge variant="default">{t('section.preference')}</Badge> {p}
                      </span>
                    ))}
                    {detail.decisionGuidance.antiPattern.map((p: string, idx: number) => (
                      <span key={`${detail.id}-anti-${idx}`} className="text-sm">
                        <Badge variant="outline">{t('section.antiPattern')}</Badge> {p}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {hasAutoGenFields(detail) && (
                <div className="flex flex-col gap-3 rounded-2xl border bg-muted/30 p-4">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {t('autoGen.title')}
                  </span>

                  {detail.supersededBy && (
                    <div className="flex items-center gap-2 text-xs text-amber-400">
                      <AlertTriangle className="h-4 w-4" aria-hidden />
                      {t('autoGen.superseded', { id: detail.supersededBy.slice(0, 8) })}
                    </div>
                  )}

                  {detail.origin && (
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{t('common:source')}</span>
                      <Badge variant="secondary">{t(`origin.${detail.origin}`)}</Badge>
                    </div>
                  )}

                  {detail.trigger && detail.trigger.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-xs text-muted-foreground">
                        {t('section.trigger')}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {detail.trigger.map((item: string, idx: number) => (
                          <Badge
                            key={`${detail.id}-trigger-${idx}`}
                            variant="outline"
                            className="font-mono text-xs"
                          >
                            {item}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {detail.preconditions && detail.preconditions.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-xs text-muted-foreground">
                        {t('section.preconditions')}
                      </span>
                      <ul className="flex flex-col gap-1">
                        {detail.preconditions.map((item: string, idx: number) => (
                          <li
                            key={`${detail.id}-precondition-${idx}`}
                            className="text-sm text-muted-foreground"
                          >
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {detail.verification && detail.verification.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-xs text-muted-foreground">
                        {t('section.verification')}
                      </span>
                      <ul className="flex flex-col gap-1">
                        {detail.verification.map(
                          (item: SkillVerificationItem, idx: number) => (
                            <li key={`${detail.id}-verification-${idx}`} className="text-sm">
                              <Badge variant="secondary" className="font-mono text-xs">
                                {item.type}
                              </Badge>
                              {item.content && (
                                <span className="ml-2 break-words">{item.content}</span>
                              )}
                            </li>
                          ),
                        )}
                      </ul>
                    </div>
                  )}

                  {detail.invalidators && detail.invalidators.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-xs text-muted-foreground">
                        {t('section.invalidators')}
                      </span>
                      <ul className="flex flex-col gap-1">
                        {detail.invalidators.map((item: string, idx: number) => (
                          <li
                            key={`${detail.id}-invalidator-${idx}`}
                            className="text-sm text-amber-400"
                          >
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <SkillCardHistorySection
                card={detail}
                bankId={detail.bankId}
                onRestored={() => {
                  void handleHistoryRestored();
                }}
              />

              <div className="flex flex-col gap-1.5">
                <span className="font-mono text-xs font-semibold text-muted-foreground">
                  {t('events.title')}
                </span>
                {eventsLoading ? (
                  <span className="text-sm text-muted-foreground">{t('common:loading')}</span>
                ) : detailEvents.length === 0 ? (
                  <span className="text-sm text-muted-foreground">{t('events.empty')}</span>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {detailEvents.map((event: SkillEventItem) => (
                      <li
                        key={event.id}
                        className="flex items-center gap-2 text-sm text-muted-foreground"
                      >
                        <Badge variant="secondary">
                          {t(`eventType.${event.eventType}`)}
                        </Badge>
                        <span className="text-xs">{toLocalTime(event.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {detailEvents.length >= EVENTS_PAGE_SIZE && (
                  <span className="font-mono text-xs text-muted-foreground">
                    {t('events.truncated', { count: EVENTS_PAGE_SIZE })}
                  </span>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};

export default SkillCardsPage;

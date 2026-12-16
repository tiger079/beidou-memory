import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type {
  Bm25BackfillResult,
  CausalBackfillResult,
  EmbeddingBackfillResult,
  EmbeddingTable,
  EntitiesBackfillResult,
  SkillNetworkBackfillResult,
} from '@shared/api.interface';
import { useBanks } from '@client/src/components/memory/BankContext';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Label } from '@client/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@client/src/components/ui/alert-dialog';
import {
  backfillBm25,
  backfillCausal,
  backfillEmbeddings,
  backfillEntities,
  backfillSkillNetwork,
  refreshEmbeddings,
  runOfflineDedup,
  type OfflineDedupResult,
} from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { logger } from '@client/src/platform/logger';

/** 批大小：向量/BM25 允许 10-300，实体回填允许 1-500，取交集内的常用档位 */
const BATCH_SIZE_OPTIONS = ['20', '50', '100', '200'];

const TABLE_OPTIONS: { value: string; labelKey: string }[] = [
  { value: 'default', labelKey: 'governance.tableDefaultOption' },
  { value: 'world_facts', labelKey: 'governance.table.worldFacts' },
  { value: 'experiences', labelKey: 'governance.table.experiences' },
  { value: 'observations', labelKey: 'governance.table.observations' },
];

type TableChoice = 'default' | EmbeddingTable;

type OpKey = 'embeddings' | 'bm25' | 'entities' | 'skillNetwork' | 'causal' | 'dedup';

const RESULT_PREFIX: Record<OpKey, string> = {
  embeddings: 'governance.resultPrefix.embeddings',
  bm25: 'governance.resultPrefix.bm25',
  entities: 'governance.resultPrefix.entities',
  skillNetwork: 'governance.resultPrefix.skillNetwork',
  causal: 'governance.resultPrefix.causal',
  dedup: 'governance.resultPrefix.dedup',
};

const GovernanceOpsPanel = () => {
  const { t } = useTranslation('ops');
  const { selectedBankId, selectedBank } = useBanks();
  const queryClient = useQueryClient();

  const [batchSize, setBatchSize] = useState('100');
  const [table, setTable] = useState<TableChoice>('default');
  const [results, setResults] = useState<Partial<Record<OpKey, string>>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState<string | null>(null);

  const tableParam: EmbeddingTable | undefined =
    table === 'default' ? undefined : table;

  const markResult = (key: OpKey, text: string): void => {
    setResults((prev: Partial<Record<OpKey, string>>) => ({ ...prev, [key]: text }));
  };

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['memory'] });
  };

  const onError = (opKey: OpKey | 'refresh') => (err: unknown): void => {
    const op: string = t(`governance.op.${opKey}`);
    logger.error('governance action failed', opKey, err);
    toast.error(getErrorMessage(err, t('governance.opFailed', { op })));
  };

  const runRefresh = async (): Promise<void> => {
    const tables: EmbeddingTable[] =
      tableParam !== undefined
        ? [tableParam]
        : ['world_facts', 'experiences', 'observations'];
    setRefreshing(true);
    try {
      let total = 0;
      for (const tbl of tables) {
        let afterId: string | undefined;
        let remaining = 0;
        do {
          const res = await refreshEmbeddings({
            table: tbl,
            batchSize: 50,
            afterId,
          });
          total += res.refreshed;
          remaining = res.remaining;
          afterId = res.lastId ?? undefined;
          setRefreshProgress(
            t('governance.refreshProgress', {
              table: t(`governance.table.${tbl === 'world_facts' ? 'worldFacts' : tbl}`),
              total,
              remaining,
            }),
          );
        } while (remaining > 0 && afterId !== undefined);
      }
      markResult('embeddings', t('governance.refreshDone', { count: total }));
      toast.success(t('governance.refreshDone', { count: total }));
      invalidate();
    } catch (err) {
      onError('refresh')(err);
    } finally {
      setRefreshing(false);
      setRefreshProgress(null);
    }
  };

  const embeddingsMutation = useMutation({
    mutationFn: (): Promise<EmbeddingBackfillResult> =>
      backfillEmbeddings({ batchSize: Number(batchSize), table: tableParam }),
    retry: false,
    onSuccess: (res: EmbeddingBackfillResult) => {
      markResult(
        'embeddings',
        t('governance.remainingRows', {
          facts: res.worldFacts,
          experiences: res.experiences,
          observations: res.observations,
        }),
      );
      toast.success(t('governance.embeddingsDone'));
      invalidate();
    },
    onError: onError('embeddings'),
  });

  const bm25Mutation = useMutation({
    mutationFn: (): Promise<Bm25BackfillResult> =>
      backfillBm25({ batchSize: Number(batchSize), table: tableParam }),
    retry: false,
    onSuccess: (res: Bm25BackfillResult) => {
      markResult(
        'bm25',
        t('governance.remainingRows', {
          facts: res.worldFacts,
          experiences: res.experiences,
          observations: res.observations,
        }),
      );
      toast.success(t('governance.bm25Done'));
      invalidate();
    },
    onError: onError('bm25'),
  });

  const entitiesMutation = useMutation({
    mutationFn: (): Promise<EntitiesBackfillResult> =>
      backfillEntities({ batchSize: Number(batchSize), table: tableParam }),
    retry: false,
    onSuccess: (res: EntitiesBackfillResult) => {
      markResult(
        'entities',
        t('governance.entitiesResult', {
          scanned: res.scanned,
          tagged: res.tagged,
          noMatch: res.noMatch,
          backfilled: res.backfilled,
          remaining: res.remaining,
        }),
      );
      toast.success(t('governance.entitiesDone'));
      invalidate();
    },
    onError: onError('entities'),
  });

  const skillNetworkMutation = useMutation({
    mutationFn: (): Promise<SkillNetworkBackfillResult> => backfillSkillNetwork(),
    retry: false,
    onSuccess: (res: SkillNetworkBackfillResult) => {
      markResult(
        'skillNetwork',
        t('governance.skillNetworkResult', {
          cards: res.cards,
          entities: res.entitiesRegistered,
          facts: res.factsTagged,
          relations: res.relationsInserted,
        }),
      );
      toast.success(t('governance.skillNetworkDone'));
      invalidate();
    },
    onError: onError('skillNetwork'),
  });

  const causalMutation = useMutation({
    mutationFn: (): Promise<CausalBackfillResult> => backfillCausal(selectedBankId),
    retry: false,
    onSuccess: (res: CausalBackfillResult) => {
      markResult(
        'causal',
        t('governance.causalResult', {
          scanned: res.scanned,
          edges: res.edges,
          skipped: res.skipped,
        }),
      );
      toast.success(t('governance.causalDone'));
      invalidate();
    },
    onError: onError('causal'),
  });

  const dedupMutation = useMutation({
    mutationFn: (): Promise<OfflineDedupResult> => runOfflineDedup(selectedBankId),
    retry: false,
    onSuccess: (res: OfflineDedupResult) => {
      const dedupKey: string =
        res.skipped && res.timedOut
          ? 'governance.dedupResultSkippedTimedOut'
          : res.skipped
            ? 'governance.dedupResultSkipped'
            : res.timedOut
              ? 'governance.dedupResultTimedOut'
              : 'governance.dedupResult';
      markResult('dedup', t(dedupKey, { exact: res.exactMerged, llm: res.llmMerged }));
      toast.success(t('governance.dedupDone'));
      invalidate();
    },
    onError: onError('dedup'),
  });

  const anyPending: boolean =
    refreshing ||
    embeddingsMutation.isPending ||
    bm25Mutation.isPending ||
    entitiesMutation.isPending ||
    skillNetworkMutation.isPending ||
    causalMutation.isPending ||
    dedupMutation.isPending;

  const resultLine = (key: OpKey) => {
    const text: string | undefined = results[key];
    if (!text) return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="font-mono text-[11px]">
          {t(RESULT_PREFIX[key])}
        </Badge>
        <span className="font-mono text-xs text-muted-foreground">{text}</span>
      </div>
    );
  };

  return (
    <Card className="rounded-3xl">
      <CardContent className="flex flex-col gap-4 p-6">
        <div className="flex flex-col gap-1">
          <span className="text-base font-medium">{t('governance.title')}</span>
          <p className="text-xs text-muted-foreground">
            {t('governance.description')}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gov-batch-size">{t('governance.batchSize')}</Label>
            <Select
              value={batchSize}
              onValueChange={(v: string) => setBatchSize(v)}
              disabled={anyPending}
            >
              <SelectTrigger id="gov-batch-size" className="w-32">
                <SelectValue placeholder={t('governance.batchPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {BATCH_SIZE_OPTIONS.map((option: string) => (
                  <SelectItem key={option} value={option}>
                    {t('governance.rowsOption', { count: option })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gov-table">{t('governance.targetTable')}</Label>
            <Select
              value={table}
              onValueChange={(v: string) => setTable(v as TableChoice)}
              disabled={anyPending}
            >
              <SelectTrigger id="gov-table" className="w-64">
                <SelectValue placeholder={t('governance.tablePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {TABLE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-2xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t('governance.embeddingsTitle')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('governance.embeddingsHint')}
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={anyPending}
                onClick={() => embeddingsMutation.mutate()}
              >
                {embeddingsMutation.isPending ? t('governance.filling') : t('governance.fillAction')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={anyPending}
                onClick={() => void runRefresh()}
                title={t('governance.refreshTitle')}
              >
                {refreshing ? t('governance.refreshing') : t('governance.refreshAction')}
              </Button>
            </div>
            {refreshProgress !== null && (
              <span className="font-mono text-xs text-muted-foreground">
                {refreshProgress}
              </span>
            )}
            {resultLine('embeddings')}
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t('governance.bm25Title')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('governance.bm25Hint')}
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={anyPending}
                onClick={() => bm25Mutation.mutate()}
              >
                {bm25Mutation.isPending ? t('governance.filling') : t('governance.fillAction')}
              </Button>
            </div>
            {resultLine('bm25')}
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t('governance.entitiesTitle')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('governance.entitiesHint')}
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={anyPending}
                onClick={() => entitiesMutation.mutate()}
              >
                {entitiesMutation.isPending ? t('governance.filling') : t('governance.fillAction')}
              </Button>
            </div>
            {resultLine('entities')}
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t('governance.skillNetworkTitle')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('governance.skillNetworkHint')}
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={anyPending}
                onClick={() => skillNetworkMutation.mutate()}
              >
                {skillNetworkMutation.isPending
                  ? t('governance.skillNetworkRunning')
                  : t('governance.skillNetworkAction')}
              </Button>
            </div>
            {resultLine('skillNetwork')}
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t('governance.causalTitle')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('governance.causalHint')}
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={anyPending || !selectedBankId}
                onClick={() => causalMutation.mutate()}
              >
                {causalMutation.isPending ? t('governance.filling') : t('governance.fillAction')}
              </Button>
            </div>
            {!selectedBankId && (
              <span className="text-xs text-muted-foreground">{t('governance.selectBankFirst')}</span>
            )}
            {resultLine('causal')}
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t('governance.dedupTitle')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('governance.dedupHint')}
                </span>
              </div>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="outline" disabled={anyPending || !selectedBankId}>
                    {dedupMutation.isPending ? t('governance.dedupRunning') : t('governance.dedupAction')}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                  <AlertDialogTitle>{t('governance.dedupConfirmTitle')}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t('governance.dedupConfirmDescription', {
                      bank: selectedBank?.name ?? selectedBankId,
                    })}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => dedupMutation.mutate()}>
                    {t('governance.dedupConfirmAction')}
                  </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
            {!selectedBankId && (
              <span className="text-xs text-muted-foreground">{t('governance.selectBankFirst')}</span>
            )}
            {resultLine('dedup')}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default GovernanceOpsPanel;

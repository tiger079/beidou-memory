import { useEffect, useRef, useState } from 'react';
import { Search, AlertTriangle, Layers, GitMerge, ListOrdered, Database } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import PageShell from '@client/src/components/memory/PageShell';
import NetworkBadge from '@client/src/components/memory/NetworkBadge';
import { useBanks } from '@client/src/components/memory/BankContext';
import { recallMemory } from '@client/src/api/memory/core';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Switch } from '@client/src/components/ui/switch';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Skeleton } from '@client/src/components/ui/skeleton';
import type {
  ChannelResult,
  MemoryItem,
  RecallChannel,
  RecallResponse,
  RerankItem,
  RrfEntry,
} from '@shared/api.interface';

const CHANNEL_LABEL_KEYS: Record<RecallChannel, string> = {
  keyword: 'channel.keyword',
  entity: 'channel.entity',
  time: 'channel.time',
  vector: 'channel.vector',
  bm25: 'channel.bm25',
  graph: 'channel.graph',
};

const SectionTitle = ({ icon: Icon, text }: { icon: typeof Layers; text: string }) => (
  <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
    <Icon className="h-3.5 w-3.5" aria-hidden />
    {text}
  </div>
);

const CONTENT_PREVIEW_MAX = 40;
const truncateText = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const ChannelSection = ({
  result,
  degraded = false,
}: {
  result: ChannelResult;
  degraded?: boolean;
}) => {
  const { t } = useTranslation('recall');
  return (
    <div className="rounded-2xl border bg-background/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <SectionTitle
          icon={Layers}
          text={t('channelTitle', {
            channel: t(CHANNEL_LABEL_KEYS[result.channel]),
            count: result.hits.length,
          })}
        />
        {degraded && (
          <Badge
            variant="outline"
            className="shrink-0 border-transparent bg-amber-500/15 font-mono text-[11px] text-amber-400"
          >
            {t('channelDegraded')}
          </Badge>
        )}
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {result.hits.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {degraded ? t('channelDegradedEmpty') : t('channelEmpty')}
          </p>
        )}
        {result.hits.map((hit) => (
          <div
            key={`${result.channel}-${hit.id}`}
            className="flex items-center justify-between gap-3"
          >
            <div className="flex min-w-0 items-center gap-2">
              <NetworkBadge network={hit.network} />
              <span className="truncate text-sm">{hit.content}</span>
            </div>
            <span className="shrink-0 font-mono text-xs text-primary">
              {hit.score.toFixed(2)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const RrfSection = ({ entries }: { entries: RrfEntry[] }) => {
  const { t } = useTranslation('recall');
  return (
    <div>
      <SectionTitle icon={GitMerge} text={t('rrfTitle', { count: entries.length })} />
      <div className="mt-3 flex flex-col gap-2">
        {entries.length === 0 && (
          <p className="text-xs text-muted-foreground">{t('rrfEmpty')}</p>
        )}
        {entries.map((entry: RrfEntry) => (
          <div
            key={entry.id}
            className="flex items-center justify-between gap-3 rounded-xl border bg-background/40 px-3 py-2"
          >
            <div className="flex min-w-0 items-center gap-2">
              <NetworkBadge network={entry.network} />
              <span className="truncate text-sm">{entry.content}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="flex gap-1">
                {entry.channels.map((ch: RecallChannel) => (
                  <Badge key={ch} variant="outline" className="font-mono text-[11px]">
                    {t(CHANNEL_LABEL_KEYS[ch])}
                  </Badge>
                ))}
              </div>
              <span className="font-mono text-xs text-primary">
                {entry.score.toFixed(4)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const RerankSection = ({
  rerank,
  degraded,
  items,
}: {
  rerank: RerankItem[] | null;
  degraded: boolean;
  items: MemoryItem[];
}) => {
  const { t } = useTranslation('recall');
  if (!rerank) {
    return (
      <div>
        <SectionTitle icon={ListOrdered} text={t('rerankLabel')} />
        <p className="mt-3 text-xs text-muted-foreground">
          {degraded ? t('rerankDegraded') : t('rerankDisabled')}
        </p>
      </div>
    );
  }
  const contentById: Map<string, string> = new Map(
    items.map((item: MemoryItem) => [item.id, item.content]),
  );

  return (
    <div>
      <SectionTitle icon={ListOrdered} text={t('rerankTitle', { count: rerank.length })} />
      <div className="mt-3 flex flex-col gap-2">
        {rerank.map((item: RerankItem) => {
          const content: string = contentById.get(item.id) ?? '';
          return (
            <div key={item.id} className="rounded-xl border bg-background/40 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-muted-foreground">
                  {item.id.slice(0, 8)}
                </span>
                <NetworkBadge network={item.network} />
              </div>
              {content !== '' && (
                <p className="mt-1.5 text-sm" title={content}>
                  {truncateText(content, CONTENT_PREVIEW_MAX)}
                </p>
              )}
              <p className="mt-1.5 text-sm text-muted-foreground">{item.reason}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const RecallTraceSkeleton = () => {
  const { t } = useTranslation('recall');
  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle className="text-base font-medium">{t('traceTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i: number) => (
          <div
            key={i}
            className="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2"
          >
            <Skeleton className="h-5 w-16 rounded-md" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-4 w-10" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
};

const FinalSection = ({ data }: { data: RecallResponse }) => {
  const { t } = useTranslation('recall');
  return (
    <div>
      <SectionTitle icon={Database} text={t('finalTitle', { count: data.items.length })} />
      <div className="mt-3 flex flex-col gap-3">
        {data.items.map((item: MemoryItem) => (
          <div key={item.id} className="rounded-xl border bg-background/40 px-3 py-2">
            <div className="flex items-center gap-2">
              <NetworkBadge network={item.network} />
              {item.sourceRef && (
                <span className="truncate font-mono text-[11px] text-muted-foreground">
                  {item.sourceRef}
                </span>
              )}
              {item.category === 'skill' && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {t('skillEta', { eta: item.eta?.toFixed(2) ?? '-' })}
                </Badge>
              )}
              {item.lowRelevance === true && (
                <Badge
                  variant="outline"
                  className="border-yellow-500/40 font-mono text-[11px] text-yellow-500"
                >
                  {t('lowRelevance')}
                </Badge>
              )}
              {item.refId != null && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {t('degradedContent')}
                </Badge>
              )}
            </div>
            <p className="mt-1.5 whitespace-pre-wrap text-sm">{item.content}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
              <span>{t('occurredAt', { time: formatDateTime(item.occurredAt) })}</span>
              <span>{t('createdAt', { time: formatDateTime(item.createdAt) })}</span>
              {item.supersededBy != null && (
                <span className="text-yellow-500">
                  {t('superseded', { id: item.supersededBy.slice(0, 8) })}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
        <span>{t('tokenBudget', { count: data.trace.tokenBudget })}</span>
        <span>{t('usedTokens', { count: data.trace.usedTokens })}</span>
        {data.trace.truncated && (
          <span className="text-yellow-500">{t('budgetTruncated')}</span>
        )}
        {data.trace.clipped === true && (
          <span className="text-yellow-500">{t('clipped')}</span>
        )}
        {data.trace.itemLimitHit === true && (
          <span className="text-yellow-500">{t('itemLimitHit')}</span>
        )}
        {(data.trace.skippedByBudget ?? 0) > 0 && (
          <span className="text-muted-foreground">
            {t('skippedByBudget', { count: data.trace.skippedByBudget ?? 0 })}
          </span>
        )}
      </div>
    </div>
  );
};

const RecallDebugPage = () => {
  const { t } = useTranslation('recall');
  const { selectedBankId } = useBanks();
  const [query, setQuery] = useState('');
  const [tokenBudget, setTokenBudget] = useState('2000');
  const [rerank, setRerank] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RecallResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 切库守卫：在途请求返回时与当前库比对，避免旧库结果渲染进新库上下文
  const bankIdRef = useRef(selectedBankId);

  useEffect(() => {
    bankIdRef.current = selectedBankId;
    setResult(null);
    setError(null);
    // 切库即作废在途请求的加载态，避免按钮永远停在「检索中…」
    setLoading(false);
  }, [selectedBankId]);

  const bankMissing = selectedBankId === '';
  const canSubmit = !bankMissing && query.trim() !== '' && !loading;

  const handleExecute = async () => {
    const requestedBankId = selectedBankId;
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const data = await recallMemory({
        bankId: requestedBankId,
        query: query.trim(),
        tokenBudget: Number(tokenBudget) || 2000,
        rerank,
      });
      if (requestedBankId !== bankIdRef.current) return;
      setResult(data);
    } catch (err: unknown) {
      if (requestedBankId !== bankIdRef.current) return;
      const msg = getErrorMessage(err, t('errorHint'));
      setError(msg);
      toast.error(t('errorTitle'), { description: msg });
    } finally {
      if (requestedBankId === bankIdRef.current) {
        setLoading(false);
      }
    }
  };

  return (
    <PageShell title={t('title')} description={t('description')} icon={Search}>
      <Card className="rounded-3xl">
        <CardHeader>
          <CardTitle className="text-base font-medium">{t('requestTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="recall-query">{t('queryLabel')}</Label>
            <Input
              id="recall-query"
              value={query}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || !canSubmit) {
                  return;
                }
                void handleExecute();
              }}
              placeholder={t('queryPlaceholder')}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="recall-token-budget">{t('tokenBudgetLabel')}</Label>
              <Input
                id="recall-token-budget"
                type="number"
                value={tokenBudget}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTokenBudget(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="flex items-end gap-3 pb-1">
              <Switch
                id="recall-rerank"
                checked={rerank}
                onCheckedChange={(v: boolean) => setRerank(v)}
              />
              <Label htmlFor="recall-rerank">{t('rerankLabel')}</Label>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              onClick={() => void handleExecute()}
              disabled={!canSubmit}
              aria-label={t('execute')}
            >
              {loading ? t('running') : t('execute')}
            </Button>
            {bankMissing && (
              <span className="text-xs text-muted-foreground">{t('selectBankFirst')}</span>
            )}
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="rounded-3xl border-destructive/40">
          <CardContent className="flex items-start gap-3 p-6">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
            <div>
              <p className="text-sm font-medium text-destructive">{t('errorTitle')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{error}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {loading && <RecallTraceSkeleton />}

      {!result && !loading && !error && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle className="text-base font-medium">{t('traceTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 p-6 pt-0">
            <p className="text-sm text-muted-foreground">{t('emptyBody')}</p>
            <p className="text-xs text-muted-foreground">{t('emptyHint')}</p>
          </CardContent>
        </Card>
      )}

      {result && (
        <Card className="rounded-3xl">
          <CardHeader>
            <CardTitle className="text-base font-medium">{t('traceTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {result.trace.channels.map((ch: ChannelResult) => (
                <ChannelSection
                  key={ch.channel}
                  result={ch}
                  degraded={ch.channel === 'entity' && result.trace.entityDegraded === true}
                />
              ))}
            </div>
            <RrfSection entries={result.trace.rrf} />
            <RerankSection
              rerank={result.trace.rerankApplied ? result.trace.rerank : null}
              degraded={result.trace.rerankDegraded === true}
              items={result.items}
            />
            <FinalSection data={result} />
          </CardContent>
        </Card>
      )}
    </PageShell>
  );
};

export default RecallDebugPage;

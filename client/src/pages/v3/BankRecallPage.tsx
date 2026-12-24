import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  FileText,
  Loader2,
  Search,
} from 'lucide-react';
import PageShell from '@client/src/components/memory/PageShell';
import NetworkBadge from '@client/src/components/memory/NetworkBadge';
import { useBanks } from '@client/src/components/memory/BankContext';
import { recallMemory } from '@client/src/api/memory/core';
import { getContentRefFulltext } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Switch } from '@client/src/components/ui/switch';
import { Textarea } from '@client/src/components/ui/textarea';
import { Skeleton } from '@client/src/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@client/src/components/ui/toggle-group';
import RecallChannelGuide from './recall/RecallChannelGuide';
import { CHANNEL_LABELS } from './recall/recall-channel-meta';
import {
  MEMORY_NETWORK_LABELS,
  isMemoryNetwork,
  type MemoryItem,
  type MemoryNetworkType,
  type RecallChannel,
  type RecallResponse,
  type RecallTrace,
  type RrfEntry,
} from '@shared/api.interface';

/** 可限定的记忆网络（对应 shared MEMORY_NETWORKS 的前三项） */
const NETWORK_OPTIONS: MemoryNetworkType[] = ['world_fact', 'experience', 'observation'];

const DEFAULT_TOKEN_BUDGET = '2000';

const EXAMPLE_QUERIES: string[] = [
  '出口防火墙双机热备切换时 VRRP 优先级怎么算？',
  'F1020 黑名单自动化的处置口径是什么？',
  '上周防火墙策略变更有哪些风险？',
];

type FulltextState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'done'; fulltext: string };

interface TraceBadgeSpec {
  key: string;
  label: string;
  warn: boolean;
  hint: string;
}

const buildTraceBadges = (trace: RecallTrace): TraceBadgeSpec[] => {
  const badges: TraceBadgeSpec[] = [];
  if (trace.rerankApplied) {
    badges.push({ key: 'rerank', label: '已重排', warn: false, hint: '本次经过 LLM listwise 重排' });
  }
  if (trace.rerankDegraded === true) {
    badges.push({
      key: 'rerankDegraded',
      label: '重排降级',
      warn: true,
      hint: '重排调用失败，已返回融合序',
    });
  }
  if (trace.entityDegraded === true) {
    badges.push({
      key: 'entityDegraded',
      label: '实体通道降级',
      warn: true,
      hint: '实体通道超时或失败，按空命中处理',
    });
  }
  if (trace.graphDegraded === true) {
    badges.push({
      key: 'graphDegraded',
      label: '图通道降级',
      warn: true,
      hint: '图通道超时或失败，按空命中处理',
    });
  }
  if (trace.truncated) {
    badges.push({ key: 'truncated', label: '预算截断', warn: true, hint: '结果按 token 预算截断' });
  }
  if (trace.budgetExceeded === true) {
    badges.push({
      key: 'budgetExceeded',
      label: '超出预算',
      warn: true,
      hint: '保底首条无法裁剪，整条超发致用量超出预算',
    });
  }
  if (trace.clipped === true) {
    badges.push({
      key: 'clipped',
      label: '首条已裁剪',
      warn: true,
      hint: '保底首条正文按预算裁剪，返回内容非全文',
    });
  }
  if (trace.itemLimitHit === true) {
    badges.push({
      key: 'itemLimitHit',
      label: '达条数上限',
      warn: true,
      hint: '因服务端条数上限（而非预算）截断',
    });
  }
  if ((trace.skippedByBudget ?? 0) > 0) {
    badges.push({
      key: 'skippedByBudget',
      label: `预算排除 ${trace.skippedByBudget ?? 0} 条`,
      warn: false,
      hint: '因预算不足被排除的候选条数',
    });
  }
  if (trace.sourceFactsTruncated === true) {
    badges.push({
      key: 'sourceFactsTruncated',
      label: '源事实截断',
      warn: true,
      hint: '观察源事实回捞被独立预算截断',
    });
  }
  return badges;
};

const ResultSkeleton = () => (
  <div className="flex flex-col gap-3" aria-busy="true" aria-live="polite">
    {Array.from({ length: 5 }).map((_, index: number) => (
      <div key={index} className="rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-4 w-16" />
        </div>
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="mt-2 h-4 w-2/3" />
        <div className="mt-3 flex gap-1.5">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-5 w-12" />
        </div>
      </div>
    ))}
  </div>
);

interface ItemRowProps {
  item: MemoryItem;
  score: number | undefined;
  channels: RecallChannel[];
  fulltext: FulltextState | undefined;
  onLoadFulltext: (refId: string) => void;
}

const ItemRow = ({ item, score, channels, fulltext, onLoadFulltext }: ItemRowProps) => (
  <div className="rounded-2xl border border-border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <NetworkBadge network={item.network} />
        <span className="truncate font-mono text-[11px] text-muted-foreground" title={item.id}>
          {item.id.slice(0, 8)}
        </span>
        {item.sourceRef && (
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {item.sourceRef}
          </span>
        )}
        {item.category === 'skill' && (
          <Badge variant="outline" className="font-mono text-[11px]">
            η {item.eta?.toFixed(2) ?? '-'}
          </Badge>
        )}
        {item.lowRelevance === true && (
          <Badge
            variant="outline"
            className="border-warning/40 font-mono text-[11px] text-warning"
            title="重排分数低于相关度门槛"
          >
            低相关
          </Badge>
        )}
        {item.refId != null && (
          <Badge variant="outline" className="font-mono text-[11px]" title="降级原文占位摘要">
            占位摘要
          </Badge>
        )}
      </div>
      <span className="shrink-0 font-mono text-xs text-primary">
        {score === undefined ? '—' : score.toFixed(4)}
      </span>
    </div>

    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{item.content}</p>

    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
      <span>发生于 {formatDateTime(item.occurredAt)}</span>
      <span>创建于 {formatDateTime(item.createdAt ?? null)}</span>
      {item.supersededBy != null && (
        <span className="text-warning" title={item.supersededBy}>
          已被 {item.supersededBy.slice(0, 8)} 取代
          {item.supersededAt ? ` · ${formatDateTime(item.supersededAt)}` : ''}
        </span>
      )}
    </div>

    {channels.length > 0 && (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {channels.map((channel: RecallChannel) => (
          <Badge key={channel} variant="outline" className="font-normal">
            {CHANNEL_LABELS[channel]}
          </Badge>
        ))}
      </div>
    )}

    {item.refId != null && (
      <div className="mt-2 flex flex-col gap-2">
        {fulltext === undefined || fulltext.phase === 'error' ? (
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => onLoadFulltext(item.refId ?? '')}
            aria-label="取回该条目的完整原文"
          >
            <FileText aria-hidden />
            取回完整原文
          </Button>
        ) : null}
        {fulltext?.phase === 'loading' && (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            正在取回原文…
          </span>
        )}
        {fulltext?.phase === 'error' && (
          <p role="alert" className="text-xs text-destructive">
            {fulltext.message}
          </p>
        )}
        {fulltext?.phase === 'done' && (
          <div className="flex flex-col gap-1 rounded-xl border border-border bg-background/40 p-3">
            <span className="text-xs font-medium text-muted-foreground">完整原文</span>
            <p className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">
              {fulltext.fulltext}
            </p>
          </div>
        )}
      </div>
    )}
  </div>
);

const BankRecallPage = () => {
  const { selectedBankId, selectedBank, loading: banksLoading } = useBanks();

  const [query, setQuery] = useState('');
  const [tokenBudget, setTokenBudget] = useState(DEFAULT_TOKEN_BUDGET);
  const [rerank, setRerank] = useState(true);
  const [prune, setPrune] = useState(true);
  const [dedup, setDedup] = useState(false);
  const [preferObservations, setPreferObservations] = useState(false);
  const [networks, setNetworks] = useState<MemoryNetworkType[]>([...NETWORK_OPTIONS]);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RecallResponse | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fulltexts, setFulltexts] = useState<Map<string, FulltextState>>(new Map());

  // 切库守卫：长请求（180s）在途时切库，旧库响应一律丢弃
  const bankIdRef = useRef(selectedBankId);

  useEffect(() => {
    bankIdRef.current = selectedBankId;
    setResult(null);
    setElapsedMs(null);
    setError(null);
    setFulltexts(new Map());
    setLoading(false);
  }, [selectedBankId]);

  const bankMissing = selectedBankId === '';
  const canSubmit = !bankMissing && query.trim() !== '' && !loading;

  const rrfById = useMemo(() => {
    const map: Map<string, RrfEntry> = new Map();
    (result?.trace.rrf ?? []).forEach((entry: RrfEntry) => map.set(entry.id, entry));
    return map;
  }, [result]);

  const traceBadges: TraceBadgeSpec[] = useMemo(
    () => (result ? buildTraceBadges(result.trace) : []),
    [result],
  );

  const handleNetworksChange = (next: string[]): void => {
    const picked: MemoryNetworkType[] = next.filter(isMemoryNetwork);
    // 至少保留一个网络，避免「全部取消」被服务端理解成空集合
    if (picked.length === 0) return;
    setNetworks(picked);
  };

  const handleFulltext = async (refId: string): Promise<void> => {
    if (refId === '') return;
    const requestedBankId = selectedBankId;
    setFulltexts((prev) => new Map(prev).set(refId, { phase: 'loading' }));
    try {
      const data = await getContentRefFulltext(refId, requestedBankId);
      if (requestedBankId !== bankIdRef.current) return;
      setFulltexts((prev) => new Map(prev).set(refId, { phase: 'done', fulltext: data.fulltext }));
    } catch (err: unknown) {
      if (requestedBankId !== bankIdRef.current) return;
      setFulltexts((prev) =>
        new Map(prev).set(refId, {
          phase: 'error',
          message: getErrorMessage(err, '取回原文失败'),
        }),
      );
    }
  };

  const handleExecute = async (): Promise<void> => {
    const requestedBankId = selectedBankId;
    if (requestedBankId === '' || query.trim() === '') return;
    if (requestedBankId !== bankIdRef.current) return;

    setError(null);
    setResult(null);
    setElapsedMs(null);
    setFulltexts(new Map());
    setLoading(true);
    const startedAt: number = performance.now();
    try {
      const data = await recallMemory({
        bankId: requestedBankId,
        query: query.trim(),
        tokenBudget: Number(tokenBudget) || Number(DEFAULT_TOKEN_BUDGET),
        rerank,
        prune: rerank ? prune : false,
        dedup,
        preferObservations,
        networks,
      });
      if (requestedBankId !== bankIdRef.current) return;
      setResult(data);
      setElapsedMs(Math.round(performance.now() - startedAt));
    } catch (err: unknown) {
      if (requestedBankId !== bankIdRef.current) return;
      setError(getErrorMessage(err, '检索失败，请稍后重试'));
    } finally {
      if (requestedBankId === bankIdRef.current) {
        setLoading(false);
      }
    }
  };

  return (
    <PageShell
      title="检索调试"
      description="六路召回 + RRF 融合 + 可选重排；结果带通道与质量标注。"
      icon={Search}
    >
      {!banksLoading && bankMissing && (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 px-4 py-3 text-sm text-muted-foreground">
          当前还没有可用的记忆库，先从顶部选择或创建记忆库。
        </div>
      )}

      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="recall-query">自然语言查询</Label>
          <Textarea
            id="recall-query"
            value={query}
            rows={3}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="例如：出口防火墙双机热备切换时 VRRP 优先级怎么算？"
            className="min-h-24"
          />
          <p className="text-xs text-muted-foreground">
            六路并行召回后按 RRF 融合：关键词、实体、时间、向量、BM25、图扩散。
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="recall-token-budget">Token 预算</Label>
            <Input
              id="recall-token-budget"
              type="number"
              min={1}
              value={tokenBudget}
              onChange={(event) => setTokenBudget(event.target.value)}
              className="font-mono"
            />
            <p className="text-xs text-muted-foreground">超出预算的候选会被截断或排除。</p>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <Switch
                id="recall-rerank"
                checked={rerank}
                onCheckedChange={(value: boolean) => setRerank(value)}
              />
              <Label htmlFor="recall-rerank">LLM 重排</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="recall-prune"
                checked={prune}
                disabled={!rerank}
                onCheckedChange={(value: boolean) => setPrune(value)}
              />
              <Label htmlFor="recall-prune" className={rerank ? '' : 'text-muted-foreground'}>
                重排后剪除未返回候选
              </Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="recall-dedup"
                checked={dedup}
                onCheckedChange={(value: boolean) => setDedup(value)}
              />
              <Label htmlFor="recall-dedup">近似重复去重</Label>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="recall-prefer-observations"
                checked={preferObservations}
                onCheckedChange={(value: boolean) => setPreferObservations(value)}
              />
              <Label htmlFor="recall-prefer-observations">偏好观察（过滤已吸收事实）</Label>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <span className="text-sm font-medium" id="recall-networks-label">
            记忆网络
          </span>
          <ToggleGroup
            type="multiple"
            variant="outline"
            size="sm"
            value={networks}
            onValueChange={handleNetworksChange}
            aria-labelledby="recall-networks-label"
            className="flex-wrap"
          >
            {NETWORK_OPTIONS.map((network: MemoryNetworkType) => (
              <ToggleGroupItem key={network} value={network} aria-label={MEMORY_NETWORK_LABELS[network]}>
                {MEMORY_NETWORK_LABELS[network]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="text-xs text-muted-foreground">至少保留一个网络；未选中的网络不占候选名额。</p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            onClick={() => void handleExecute()}
            disabled={!canSubmit}
            aria-label="执行检索"
            className="gap-1.5"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Search className="h-4 w-4" aria-hidden />
            )}
            {loading ? '检索中…' : '检索'}
          </Button>
          {result && !loading && (
            <span className="font-mono text-xs text-muted-foreground">
              {selectedBank?.name ?? ''}
            </span>
          )}
        </div>
      </section>

      <RecallChannelGuide result={result} />

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
            <span className="min-w-0 break-words text-destructive">{error}</span>
          </span>
          <Button variant="outline" size="sm" onClick={() => void handleExecute()} disabled={loading}>
            重试
          </Button>
        </div>
      )}

      {loading && <ResultSkeleton />}

      {!loading && !result && !error && (
        <section className="rounded-2xl border border-dashed border-border bg-card p-5 sm:p-6">
          <h2 className="text-base font-medium text-foreground">还没有检索过</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            写一条自然语言查询后点「检索」，这里会出现排序后的记忆与每条命中的通道。
          </p>

          <div className="mt-4">
            <p className="text-xs font-medium text-muted-foreground">示例查询</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {EXAMPLE_QUERIES.map((example: string) => (
                <Button
                  key={example}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto whitespace-normal py-2 text-left text-xs"
                  onClick={() => setQuery(example)}
                >
                  {example}
                </Button>
              ))}
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <p className="text-xs font-medium text-foreground">会得到什么</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                按 RRF 融合分排序的记忆条目，带网络、命中通道与分数。
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <p className="text-xs font-medium text-foreground">每条包含</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                发生与创建时间、相关度/低相关标注；降级摘要可继续取回完整原文。
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <p className="text-xs font-medium text-foreground">检索不会写库</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                只读当前库；预算、重排或通道降级都会在 trace 里明确标出。
              </p>
            </div>
          </div>
        </section>
      )}

      {!loading && result && (
        <div className="flex flex-col gap-4">
          <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
              <span className="text-sm">
                命中 <span className="font-mono text-primary">{result.items.length}</span> 条
              </span>
              <span className="text-sm text-muted-foreground">
                请求耗时{' '}
                <span className="font-mono text-foreground">
                  {elapsedMs === null ? '—' : `${elapsedMs} ms`}
                </span>
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                tokens {result.trace.usedTokens}/{result.trace.tokenBudget}
              </span>
              <span className="font-mono text-xs text-muted-foreground">融合 RRF k=60</span>
            </div>
            {traceBadges.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {traceBadges.map((badge: TraceBadgeSpec) => (
                  <Badge
                    key={badge.key}
                    variant="outline"
                    className={badge.warn ? 'border-warning/40 text-warning' : 'text-muted-foreground'}
                    title={badge.hint}
                  >
                    {badge.label}
                  </Badge>
                ))}
              </div>
            )}
          </section>

          {result.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
              <p className="text-sm">没有命中的记忆</p>
              <p className="mt-1 text-xs text-muted-foreground">
                换个说法、调高 token 预算，或把更多记忆网络纳入召回。
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {result.items.map((item: MemoryItem) => {
                const entry: RrfEntry | undefined = rrfById.get(item.id);
                return (
                  <ItemRow
                    key={item.id}
                    item={item}
                    score={entry?.score}
                    channels={entry?.channels ?? []}
                    fulltext={item.refId != null ? fulltexts.get(item.refId) : undefined}
                    onLoadFulltext={(refId: string) => void handleFulltext(refId)}
                  />
                );
              })}
            </div>
          )}

        </div>
      )}
    </PageShell>
  );
};

export default BankRecallPage;

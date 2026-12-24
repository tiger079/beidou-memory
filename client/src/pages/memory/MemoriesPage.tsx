import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Database, Search, Sparkles, Table2 } from 'lucide-react';
import { toast } from 'sonner';
import { Table, TableColumnsType } from '@client/src/platform/table';
import type {
  Experience,
  ListQuery,
  MemoryNetworkType,
  MentalModel,
  Observation,
  PageResult,
  WorldFact,
} from '@shared/api.interface';
import PageShell from '@client/src/components/memory/PageShell';
import { useBanks } from '@client/src/components/memory/BankContext';
import { useBankViewState } from '@client/src/components/memory/use-bank-view-state';
import ConstellationGraph from '@client/src/components/memory/ConstellationGraph';
import ContentRefDialog from '@client/src/components/memory/ContentRefDialog';
import {
  listExperiences,
  listFacts,
  listMentalModels,
  listObservations,
} from '@client/src/api/memory/networks';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@client/src/components/ui/tabs';
import { logger } from '@client/src/platform/logger';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';

const PAGE_SIZE = 20;

const NETWORK_TABS: {
  key: MemoryNetworkType;
  /** 网络名统一走 common:network.*，渲染处 t() */
  labelKey: 'worldFact' | 'experience' | 'observation' | 'mentalModel';
}[] = [
  { key: 'world_fact', labelKey: 'worldFact' },
  { key: 'experience', labelKey: 'experience' },
  { key: 'observation', labelKey: 'observation' },
  { key: 'mental_model', labelKey: 'mentalModel' },
];

/** 列标题存翻译 key，渲染处 t()，切语言即时生效 */
const NETWORK_META: Record<
  MemoryNetworkType,
  { metaTitle: string; timeTitle: string }
> = {
  world_fact: { metaTitle: 'common:source', timeTitle: 'time.occurredAt' },
  experience: { metaTitle: 'meta.agent', timeTitle: 'time.occurredAt' },
  observation: { metaTitle: 'meta.confidence', timeTitle: 'time.updatedAt' },
  mental_model: { metaTitle: 'common:source', timeTitle: 'time.refreshedAt' },
};

interface MemoryRow {
  id: string;
  content: string;
  /** 悬停提示原文；心智模型的问答对在渲染期拼装 */
  tooltip: string;
  /** 元信息列业务值（来源 / Agent），服务端数据不翻译 */
  metaText: string | null;
  /** 观察置信度（0-1），非观察为 null */
  confidence: number | null;
  /** 观察佐证条数 */
  proofCount: number | null;
  /** 心智模型问答对，渲染期拼装提示文案 */
  qa: { question: string; answer: string } | null;
  time: string | null;
  /** 观察条目额外展示上卷发生时间（服务端已透出），其余网络与 time 同源 */
  occurredAt: string | null;
  /** v1.47.0 跨期事件区间终点：非空时与 occurredAt 构成区间，单点事件为空 */
  occurredEnd: string | null;
  entities: string[] | null;
  /** M5 大块 offload：降级原文整存行（refId 非空或 content 以 [ref: 开头） */
  degraded: boolean;
  /** M5：content_refs 引用 id，用于按需取回全文 */
  refId: string | null;
}

/** M5：后端补充 refId 字段后直接用；未补充时回退 content 的 [ref: 前缀判断 */
const isDegradedRow = (
  it: { content: string; refId?: string | null },
): boolean =>
  (it.refId !== undefined && it.refId !== null && it.refId !== '') ||
  it.content.startsWith('[ref:');

const DegradedBadge = () => {
  const { t } = useTranslation('memories');
  return (
    <Badge
      variant="outline"
      className="shrink-0 border-transparent bg-amber-500/15 font-mono text-[11px] text-amber-400"
    >
      {t('degradedBadge')}
    </Badge>
  );
};

const mapFacts = (items: WorldFact[]): MemoryRow[] =>
  items.map((it: WorldFact) => ({
    id: it.id,
    content: it.content,
    tooltip: it.content,
    metaText: it.source,
    confidence: null,
    proofCount: null,
    qa: null,
    time: it.occurredAt,
    occurredAt: it.occurredAt,
    occurredEnd: it.occurredEnd ?? null,
    entities: it.entities,
    refId: it.refId ?? null,
    degraded: isDegradedRow(it),
  }));

const mapExperiences = (items: Experience[]): MemoryRow[] =>
  items.map((it: Experience) => ({
    id: it.id,
    content: it.content,
    tooltip: it.content,
    metaText: it.agent,
    confidence: null,
    proofCount: null,
    qa: null,
    time: it.occurredAt,
    occurredAt: it.occurredAt,
    occurredEnd: it.occurredEnd ?? null,
    entities: it.entities,
    refId: it.refId ?? null,
    degraded: isDegradedRow(it),
  }));

const mapObservations = (items: Observation[]): MemoryRow[] =>
  items.map((it: Observation) => ({
    id: it.id,
    content: it.statement,
    tooltip: it.statement,
    metaText: null,
    confidence: it.confidence,
    proofCount: it.proofCount,
    qa: null,
    time: it.updatedAt,
    occurredAt: it.occurredAt,
    occurredEnd: null,
    entities: null,
    refId: null,
    degraded: false,
  }));

const mapMentalModels = (items: MentalModel[]): MemoryRow[] =>
  items.map((it: MentalModel) => ({
    id: it.id,
    content: it.question,
    tooltip: '',
    metaText: null,
    confidence: null,
    proofCount: null,
    qa: { question: it.question, answer: it.answer },
    time: it.refreshedAt,
    occurredAt: null,
    occurredEnd: null,
    entities: null,
    refId: null,
    degraded: false,
  }));

/** 发生时间渲染：区间事件（occurredEnd 非空）两行展示起止，单点事件与改动前一致 */
const renderOccurredTime = (
  occurredAt: string | null,
  occurredEnd: string | null,
): ReactNode => {
  if (!occurredAt) return '-';
  if (!occurredEnd) {
    return <span className="font-mono text-xs">{formatDateTime(occurredAt)}</span>;
  }
  return (
    <div className="flex flex-col font-mono text-xs">
      <span>{formatDateTime(occurredAt)}</span>
      <span>~ {formatDateTime(occurredEnd)}</span>
    </div>
  );
};

const occurredColumns = (title: string): TableColumnsType<MemoryRow> => [
  {
    title,
    key: 'occurredAt',
    width: 170,
    render: (_v: unknown, row: MemoryRow) =>
      renderOccurredTime(row.occurredAt, row.occurredEnd),
  },
];

interface NetworkTableProps {
  bankId: string;
  network: MemoryNetworkType;
  keyword: string;
  page: number;
  onPageChange: (page: number) => void;
}

const NetworkTable = ({
  bankId,
  network,
  keyword,
  page,
  onPageChange,
}: NetworkTableProps) => {
  const { t } = useTranslation('memories');
  const [rows, setRows] = useState<MemoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const reqRef = useRef(0);
  const [refOpen, setRefOpen] = useState(false);
  const [activeRefId, setActiveRefId] = useState<string | null>(null);

  const openRefFulltext = useCallback((refId: string): void => {
    setActiveRefId(refId);
    setRefOpen(true);
  }, []);

  const fetchRows = useCallback(
    async (p: number, ps: number): Promise<PageResult<MemoryRow>> => {
      const q: ListQuery = {
        bankId,
        page: p,
        pageSize: ps,
        keyword: keyword || undefined,
      };
      switch (network) {
        case 'world_fact': {
          const r = await listFacts(q);
          return { ...r, items: mapFacts(r.items) };
        }
        case 'experience': {
          const r = await listExperiences(q);
          return { ...r, items: mapExperiences(r.items) };
        }
        case 'observation': {
          const r = await listObservations(q);
          return { ...r, items: mapObservations(r.items) };
        }
        default: {
          const r = await listMentalModels(q);
          return { ...r, items: mapMentalModels(r.items) };
        }
      }
    },
    [bankId, network, keyword],
  );

  const load = useCallback(async (targetPage: number): Promise<void> => {
    setLoading(true);
    const reqId = reqRef.current + 1;
    reqRef.current = reqId;
    try {
      const res = await fetchRows(targetPage, PAGE_SIZE);
      if (reqId !== reqRef.current) return;
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      if (reqId !== reqRef.current) return;
      logger.error('加载网络记忆列表失败', err);
        toast.error(
          getErrorMessage(err, t('listLoadFailed')),
        );
    } finally {
      if (reqId === reqRef.current) setLoading(false);
    }
  }, [fetchRows, t]);

  const scopeKey = `${bankId}|${keyword}`;
  const scopeRef = useRef<string>(scopeKey);

  useEffect(() => {
    if (scopeRef.current !== scopeKey) {
      scopeRef.current = scopeKey;
      if (page !== 1) {
        onPageChange(1);
        return;
      }
    }
    void load(page);
  }, [scopeKey, page, load, onPageChange]);

  const columns = useMemo<TableColumnsType<MemoryRow>>(() => {
    const meta = NETWORK_META[network];
    return [
      {
        title: t('columns.content'),
        key: 'content',
        width: 420,
        render: (_v: unknown, row: MemoryRow) => (
          <div className="flex flex-wrap items-start gap-1.5">
            {row.degraded &&
              (row.refId ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-transparent bg-amber-500/15 font-mono text-[11px] text-amber-400"
                  aria-label={t('openRefFulltextAria', { id: row.id })}
                  onClick={() => openRefFulltext(row.refId ?? '')}
                >
                  {t('degradedBadge')}
                </Button>
              ) : (
                <DegradedBadge />
              ))}
            <div
              className="line-clamp-2 max-w-md whitespace-pre-wrap text-sm leading-relaxed"
              title={row.qa
                ? t('qaTooltip', {
                  question: row.qa.question,
                  answer: row.qa.answer,
                })
                : row.tooltip}
            >
              {row.content}
            </div>
          </div>
        ),
      },
      {
        title: t(meta.metaTitle),
        key: 'meta',
        width: 170,
        render: (_v: unknown, row: MemoryRow): ReactNode => {
          if (row.confidence !== null) {
            return (
              <span className="flex items-center gap-2">
                <span className="font-mono text-xs text-primary">
                  {Math.round(row.confidence * 100)}%
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {t('meta.evidence', { count: row.proofCount ?? 0 })}
                </span>
              </span>
            );
          }
          if (row.metaText !== null) {
            return <span className="font-mono text-xs">{row.metaText}</span>;
          }
          return <span className="text-xs text-muted-foreground">-</span>;
        },
      },
      {
        title: t(meta.timeTitle),
        key: 'time',
        width: 170,
        render: (_v: unknown, row: MemoryRow) =>
          row.time ? (
            row.occurredEnd && row.time === row.occurredAt ? (
              renderOccurredTime(row.time, row.occurredEnd)
            ) : (
              <span className="font-mono text-xs">
                {formatDateTime(row.time)}
              </span>
            )
          ) : (
            '-'
          ),
      },
      ...(network === 'observation' ? occurredColumns(t('time.occurredAt')) : []),
      {
        title: t('columns.entities'),
        key: 'entities',
        width: 240,
        render: (_v: unknown, row: MemoryRow) =>
          row.entities && row.entities.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              {row.entities.slice(0, 3).map((e: string) => (
                <Badge key={e} variant="outline" className="font-mono text-[11px]">
                  {e}
                </Badge>
              ))}
              {row.entities.length > 3 && (
                <span className="font-mono text-xs text-muted-foreground">
                  +{row.entities.length - 3}
                </span>
              )}
            </div>
          ) : (
            '-'
          ),
      },
    ];
  }, [network, openRefFulltext, t]);

  return (
    <Card className="rounded-3xl">
      <CardContent className="p-6">
        <Table
          columns={columns}
          dataSource={rows}
          rowKey="id"
          loading={loading}
          scroll={{ x: network === 'observation' ? 1170 : 1000, y: 500 }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            onChange: (p: number) => onPageChange(p),
          }}
          locale={{
            emptyText: (
              <span className="text-sm text-muted-foreground">
                {keyword ? t('emptySearch') : t('emptyBank')}
              </span>
            ),
          }}
        />
        <ContentRefDialog
          bankId={bankId}
          refId={activeRefId}
          open={refOpen}
          onOpenChange={setRefOpen}
        />
      </CardContent>
    </Card>
  );
};

const MemoriesPage = () => {
  const { t } = useTranslation('memories');
  const { selectedBankId } = useBanks();
  // 二级标签/页码/关键词都在 URL 上（v1.82.0）：切到别的视图再回来、刷新、分享都保活
  const { subTab, page, q, setFilter, setSubTab, setPage } = useBankViewState();
  const view: 'table' | 'graph' = subTab === 'graph' ? 'graph' : 'table';
  const activeNetwork: MemoryNetworkType =
    NETWORK_TABS.find((tab) => tab.key === subTab)?.key ?? 'world_fact';
  const [keywordInput, setKeywordInput] = useState(q);
  const keyword: string = q;

  const applyKeyword = useCallback((): void => {
    setFilter({ q: keywordInput.trim(), page: 1 });
  }, [keywordInput, setFilter]);

  const actions = (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        applyKeyword();
      }}
    >
      <Input
        value={keywordInput}
        onChange={(e: ChangeEvent<HTMLInputElement>) =>
          setKeywordInput(e.target.value)
        }
        placeholder={t('keywordPlaceholder')}
        aria-label={t('keywordAria')}
        className="w-56"
      />
      <Button size="icon" type="submit" aria-label={t('searchAria')}>
        <Search aria-hidden />
      </Button>
      <Button
        type="button"
        variant={view === 'table' ? 'default' : 'outline'}
        aria-pressed={view === 'table'}
        onClick={() => setSubTab(activeNetwork)}
      >
        <Table2 aria-hidden />
        {t('tableView')}
      </Button>
      <Button
        type="button"
        variant={view === 'graph' ? 'default' : 'outline'}
        aria-pressed={view === 'graph'}
        onClick={() => setSubTab('graph')}
      >
        <Sparkles aria-hidden />
        {t('graphView')}
      </Button>
    </form>
  );

  return (
    <PageShell
      title={t('title')}
      description={t('description')}
      icon={Database}
      actions={actions}
    >
      {!selectedBankId ? (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t('selectBankFirst')}
        </div>
      ) : view === 'table' ? (
        <Tabs
          value={activeNetwork}
          onValueChange={(v: string) => {
            const next = NETWORK_TABS.find((tab) => tab.key === v);
            if (next) {
              setSubTab(next.key);
              setPage(1);
            }
          }}
        >
          <TabsList>
            {NETWORK_TABS.map((tab) => (
              <TabsTrigger key={tab.key} value={tab.key}>
                {t(`common:network.${tab.labelKey}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          <NetworkTable
            key={activeNetwork}
            bankId={selectedBankId}
            network={activeNetwork}
            keyword={keyword}
            page={page}
            onPageChange={setPage}
          />
        </Tabs>
      ) : (
        <ConstellationGraph bankId={selectedBankId} />
      )}
    </PageShell>
  );
};

export default MemoriesPage;

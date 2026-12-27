import { useQuery } from '@tanstack/react-query';
import { FlaskConical, RefreshCw } from 'lucide-react';
import type {
  EvolutionAblationCard,
  EvolutionAblationReport,
} from '@shared/api.interface';
import { SKILL_CARD_ORIGIN_LABELS } from '@shared/api.interface';
import { getEvolutionAblation } from '@client/src/api/memory/evolution';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import {
  SkillStatusBadge,
  SummaryTile,
  VerdictBadge,
} from './evolution-shared';

const ABLATION_COLUMNS: string[] = [
  '卡片名称',
  'η',
  '试验',
  'estTokens',
  'salvagePer1kTok',
  '裁决',
  '裁决依据',
  '操作',
];

const SKELETON_ROWS = 4;

interface AblationSectionProps {
  bankId: string;
  onRetire: (card: EvolutionAblationCard) => void;
}

const AblationSection = ({ bankId, onRetire }: AblationSectionProps) => {
  const query = useQuery<EvolutionAblationReport>({
    queryKey: ['v3-evolution-ablation', bankId],
    enabled: bankId !== '',
    retry: false,
    queryFn: () => getEvolutionAblation(bankId),
  });

  const report: EvolutionAblationReport | null = query.data ?? null;
  const cards: EvolutionAblationCard[] = report?.cards ?? [];
  const totals: EvolutionAblationReport['totals'] | null =
    report?.totals ?? null;

  const renderBody = () => {
    if (query.isPending) {
      return Array.from({ length: SKELETON_ROWS }).map(
        (_v: unknown, rowIndex: number) => (
          <tr key={rowIndex} className="border-b border-border/60 last:border-0">
            {ABLATION_COLUMNS.map((label: string) => (
              <td key={label} className="py-2.5 pr-3">
                <Skeleton className="h-4 w-full" />
              </td>
            ))}
          </tr>
        ),
      );
    }
    if (query.isError) {
      return (
        <tr className="border-0">
          <td colSpan={ABLATION_COLUMNS.length} className="py-6 text-center">
            <p className="break-words text-xs text-destructive">
              {getErrorMessage(query.error, '加载消融裁判报告失败')}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => void query.refetch()}
            >
              重新加载
            </Button>
          </td>
        </tr>
      );
    }
    if (cards.length === 0) {
      return (
        <tr className="border-0">
          <td
            colSpan={ABLATION_COLUMNS.length}
            className="py-8 text-center text-xs text-muted-foreground"
          >
            本库还没有技能卡：消融裁判会在出现技能卡之后给出保留、建议退役或红线保护的判定。
          </td>
        </tr>
      );
    }
    return cards.map((card: EvolutionAblationCard) => (
      <tr
        key={card.skillCardId}
        className="border-b border-border/60 last:border-0 hover:bg-accent/40"
      >
        <td className="min-w-[200px] py-2.5 pr-3">
          <span
            className="block max-w-[260px] truncate text-sm text-foreground"
            title={card.name}
          >
            {card.name}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            <SkillStatusBadge status={card.status} />
            <span className="text-xs text-muted-foreground">
              {SKILL_CARD_ORIGIN_LABELS[card.origin] ?? card.origin}
            </span>
          </span>
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-foreground">
          {card.eta.toFixed(4)}
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-muted-foreground">
          {card.trialsPassed}/{card.trialsAttempted}
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-muted-foreground">
          {card.estTokens.toLocaleString('zh-CN')}
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs tabular-nums text-muted-foreground">
          {card.salvagePer1kTok.toFixed(2)}
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3">
          <VerdictBadge verdict={card.verdict} />
        </td>
        <td className="min-w-[220px] py-2.5 pr-3">
          <span
            className="block max-w-[320px] truncate text-xs text-muted-foreground"
            title={card.verdictReason}
          >
            {card.verdictReason}
          </span>
        </td>
        <td className="whitespace-nowrap py-2.5 pr-3">
          {card.verdict === 'retire_candidate' && card.status !== 'archived' ? (
            <Button
              variant="outline"
              size="sm"
              aria-label={`发起退役试验：${card.name}`}
              onClick={() => onRetire(card)}
            >
              <FlaskConical aria-hidden />
              发起退役试验
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </td>
      </tr>
    ));
  };

  return (
    <>
      <section
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        data-ai-section-type="card-stat"
      >
        <SummaryTile
          label="技能卡总数"
          value={totals === null ? '—' : totals.cards.toLocaleString('zh-CN')}
          hint="参与消融裁判的技能卡"
          loading={query.isPending}
        />
        <SummaryTile
          label="建议退役"
          value={
            totals === null
              ? '—'
              : totals.retireCandidates.toLocaleString('zh-CN')
          }
          hint="试验零成功且 η 偏低，可发起退役试验"
          loading={query.isPending}
        />
        <SummaryTile
          label="红线保护"
          value={
            totals === null
              ? '—'
              : totals.protectedCards.toLocaleString('zh-CN')
          }
          hint="人工上报或固定卡，不参与自动演化"
          loading={query.isPending}
        />
        <SummaryTile
          label="正文 token 估算合计"
          value={
            totals === null ? '—' : totals.estTokens.toLocaleString('zh-CN')
          }
          hint="按卡片正文估算的边际 token 成本"
          loading={query.isPending}
        />
      </section>

      <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-medium text-foreground">消融裁判</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              按技能卡的试验回放估算边际效用，给出保留、建议退役或红线保护；建议退役的卡可一键发起退役试验。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {report !== null && (
              <span className="font-mono text-xs text-muted-foreground">
                生成于 {formatDateTime(report.generatedAt)}
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={query.isFetching || bankId === ''}
              onClick={() => void query.refetch()}
            >
              <RefreshCw
                className={query.isFetching ? 'animate-spin' : undefined}
                aria-hidden
              />
              刷新
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                {ABLATION_COLUMNS.map((label: string) => (
                  <th key={label} scope="col" className="py-2 pr-3 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{renderBody()}</tbody>
          </table>
        </div>
      </section>
    </>
  );
};

export default AblationSection;

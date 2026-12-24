import {
  type EntityMergeDecisionStatus,
  type EntityMergeImpact,
  type EntityMergePreviewCluster,
  type EntityMergeTier,
} from '@shared/api.interface';

/** 档位筛选值：all 表示不筛选 */
export type TierFilter = 'all' | EntityMergeTier;

/** 档位筛选项：高风险（caution）在前，默认不勾选 */
export const TIER_FILTER_OPTIONS: { value: TierFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'tier.all' },
  { value: 'caution', labelKey: 'tier.caution' },
  { value: 'decorative', labelKey: 'tier.decorative' },
  { value: 'writing', labelKey: 'tier.writing' },
];

export const EMPTY_IMPACT: EntityMergeImpact = {
  entitiesToDelete: 0,
  relationsToRewrite: 0,
  relationsToDedup: 0,
  memoriesToRetag: 0,
  aliasesAfter: 0,
};

/** 各簇 impact 求和；没有 impact（未取详情）的簇按 0 计 */
export function sumImpact(clusters: EntityMergePreviewCluster[]): EntityMergeImpact {
  return clusters.reduce<EntityMergeImpact>((acc: EntityMergeImpact, cluster) => {
    const impact: EntityMergeImpact | undefined = cluster.impact;
    if (!impact) return acc;
    return {
      entitiesToDelete: acc.entitiesToDelete + impact.entitiesToDelete,
      relationsToRewrite: acc.relationsToRewrite + impact.relationsToRewrite,
      relationsToDedup: acc.relationsToDedup + impact.relationsToDedup,
      memoriesToRetag: acc.memoriesToRetag + impact.memoriesToRetag,
      aliasesAfter: acc.aliasesAfter + impact.aliasesAfter,
    };
  }, { ...EMPTY_IMPACT });
}

/** 档位 badge 配色：需警惕=危险色 / 装饰剥离=琥珀 / 书写变体=中性 */
export function tierBadgeClass(tier: EntityMergeTier): string {
  if (tier === 'caution') return 'border-destructive/40 text-destructive';
  if (tier === 'decorative') return 'border-amber-500/40 text-amber-400';
  return 'text-muted-foreground';
}

/** 裁决状态 badge 配色 */
export function decisionStatusClass(status: EntityMergeDecisionStatus): string {
  if (status === 'merged') return 'border-primary/40 text-primary';
  if (status === 'restored') return 'border-amber-500/40 text-amber-400';
  return 'text-muted-foreground';
}

/** 前端过滤：档位 + 名称关键词（规范名或任一变体） */
export function filterClusters(
  clusters: EntityMergePreviewCluster[],
  tierFilter: TierFilter,
  keyword: string,
): EntityMergePreviewCluster[] {
  const trimmed: string = keyword.trim().toLowerCase();
  return clusters.filter((cluster: EntityMergePreviewCluster) => {
    if (tierFilter !== 'all' && cluster.tier !== tierFilter) return false;
    if (trimmed.length === 0) return true;
    if (cluster.canonical.toLowerCase().includes(trimmed)) return true;
    return cluster.variants.some((variant: string) =>
      variant.toLowerCase().includes(trimmed),
    );
  });
}

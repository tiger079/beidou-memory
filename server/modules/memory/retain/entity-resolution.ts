import type { PostgresJsDatabase } from '@server/database/database.provider';
import { eq } from 'drizzle-orm';
import { entities as entitiesTable } from '@server/database/schema';
import { coerceStringArray } from '../ai.service';
import { clusterNamesBy } from '../entity-cluster.shared';
import {
  TRIGRAM_CANDIDATE_THRESHOLD,
  canClusterNewNames,
  canMergeIntoExisting,
  trigramJaccardSets,
  trigramSet,
} from '../entity-similarity';

/** 实体归一结果：已存在实体的新增别名 */
export interface AliasUpdate {
  id: string;
  aliases: string[];
}

/** 实体归一产物：改写后的名称集、待新建实体、别名回填与名称改写表 */
export interface EntityResolution {
  resolvedNames: string[];
  newEntities: string[];
  aliasUpdates: AliasUpdate[];
  nameMap: Map<string, string>;
  batchAliases: { name: string; aliases: string[] }[];
}

/** 实体归一选项 */
export interface EntityResolutionOptions {
  /**
   * 是否允许写入期自动模糊归并。缺省 false = 手动合并：
   * 只做 exact-lower 精确匹配与大小写/标点变体别名回填，
   * 任何「有点像」的名称一律新建实体行，交由人工核验后再合并。
   */
  autoMerge?: boolean;
}

/**
 * 实体归一：exact-lower 命中优先（大小写/标点变体回填 aliases）；
 * autoMerge=true 时才走 trigram 候选预筛 + 双门（数字兼容 + 装饰残差白
 * 名单）模糊归并，并做批内新名称 union-find 聚类（canonical 最短→字典序）。
 * 缺省 autoMerge=false：宁可不合并也不误合并，候选转人工核验。
 */
export async function resolveEntities(
  db: PostgresJsDatabase,
  bankId: string,
  extractedNames: string[],
  options: EntityResolutionOptions = {},
): Promise<EntityResolution> {
  const autoMerge: boolean = options.autoMerge === true;
  const existingRows = await db
    .select()
    .from(entitiesTable)
    .where(eq(entitiesTable.bankId, bankId));

  interface Canonical {
    id: string;
    name: string;
    aliases: string[];
  }
  const byLower = new Map<string, Canonical>();
  const canonicals: { row: Canonical; trigrams: Set<string> }[] = [];
  for (const row of existingRows) {
    const canonical: Canonical = {
      id: row.id,
      name: row.name,
      aliases: coerceStringArray(row.aliases),
    };
    byLower.set(row.name.toLowerCase(), canonical);
    for (const alias of canonical.aliases) {
      byLower.set(alias.toLowerCase(), canonical);
    }
    if (autoMerge) {
      canonicals.push({ row: canonical, trigrams: trigramSet(row.name) });
    }
  }

  const resolvedNames: string[] = [];
  const nameMap = new Map<string, string>();
  const aliasAdditions = new Map<
    string,
    { canonical: Canonical; adds: Set<string> }
  >();
  const trackAlias = (hit: Canonical, variant: string): void => {
    if (hit.name === variant || hit.aliases.includes(variant)) return;
    const tracked = aliasAdditions.get(hit.id) ?? {
      canonical: hit,
      adds: new Set<string>(),
    };
    tracked.adds.add(variant);
    aliasAdditions.set(hit.id, tracked);
  };
  const pendingNew: string[] = [];

  for (const raw of extractedNames) {
    const name = raw.trim();
    if (name.length === 0) continue;
    const hit = byLower.get(name.toLowerCase());
    if (hit) {
      nameMap.set(name, hit.name);
      if (!resolvedNames.includes(hit.name)) resolvedNames.push(hit.name);
      trackAlias(hit, name);
      continue;
    }
    if (!autoMerge) {
      nameMap.set(name, name);
      if (!pendingNew.includes(name)) pendingNew.push(name);
      continue;
    }
    const queryTrigrams = trigramSet(name);
    let best: Canonical | null = null;
    let bestScore = 0;
    for (const candidate of canonicals) {
      const tri = trigramJaccardSets(queryTrigrams, candidate.trigrams);
      if (tri < TRIGRAM_CANDIDATE_THRESHOLD || tri <= bestScore) continue;
      if (!canMergeIntoExisting(candidate.row.name, name)) continue;
      best = candidate.row;
      bestScore = tri;
    }
    if (best !== null) {
      nameMap.set(name, best.name);
      if (!resolvedNames.includes(best.name)) resolvedNames.push(best.name);
      trackAlias(best, name);
      continue;
    }
    nameMap.set(name, name);
    if (!pendingNew.includes(name)) pendingNew.push(name);
  }

  const canonicalByName: Map<string, string> = autoMerge
    ? clusterNamesBy(pendingNew, canClusterNewNames)
    : new Map<string, string>();
  const newEntities: string[] = [];
  for (const name of pendingNew) {
    const canonical = canonicalByName.get(name) ?? name;
    nameMap.set(name, canonical);
    if (!newEntities.includes(canonical)) newEntities.push(canonical);
    if (!resolvedNames.includes(canonical)) resolvedNames.push(canonical);
    const existingCanonical = byLower.get(canonical.toLowerCase());
    if (existingCanonical !== undefined) {
      trackAlias(existingCanonical, name);
    }
  }

  const aliasUpdates: AliasUpdate[] = [];
  for (const tracked of aliasAdditions.values()) {
    if (tracked.canonical.id.length === 0) continue;
    aliasUpdates.push({
      id: tracked.canonical.id,
      aliases: [...tracked.canonical.aliases, ...tracked.adds],
    });
  }
  const batchAliasAdds = new Map<string, Set<string>>();
  for (const name of pendingNew) {
    const canonical = canonicalByName.get(name) ?? name;
    if (canonical === name) continue;
    const adds = batchAliasAdds.get(canonical) ?? new Set<string>();
    adds.add(name);
    batchAliasAdds.set(canonical, adds);
  }
  return {
    resolvedNames,
    newEntities,
    aliasUpdates,
    nameMap,
    batchAliases: [...batchAliasAdds.entries()].map(
      ([canonical, adds]: [string, Set<string>]) => ({
        name: canonical,
        aliases: [...adds],
      }),
    ),
  };
}

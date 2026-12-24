import { and, inArray, sql, type Column, type SQL } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { observations, skillCards, worldFacts } from '@server/database/schema';

type SkillSourceDb = Pick<PostgresJsDatabase, 'select'>;

function stringIds(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v: unknown): v is string => typeof v === 'string')
    : [];
}

/**
 * jsonb 字符串数组列与候选 id 集合有交集的条件（禁用 ?| 算子：
 * 会被 db-execute 当占位符、且运行时不需要）。candidateIds 须非空。
 */
export function jsonbArrayIntersectsSql(
  column: Column,
  candidateIds: string[],
): SQL {
  const ids: SQL = sql.join(
    candidateIds.map((id: string) => sql`${id}`),
    sql`, `,
  );
  return sql`EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(${column}) AS src
    WHERE src IN (${ids})
  )`;
}

/**
 * 排除技能来源记忆的条件（SQL 反连接，供候选窗口在 LIMIT 前下推豁免，
 * 避免先截断后剔除导致有效候选缩水）。仅适用于 world_facts 主查询。
 */
export function skillSourceExclusionSql(bankId: string): SQL {
  return sql`NOT EXISTS (
    SELECT 1 FROM ${skillCards} sc
    WHERE sc.bank_id = ${bankId}
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(sc.source_memory_ids) AS src
        WHERE src = ${worldFacts.id}::text
      )
  )`;
}

/**
 * 技能来源记忆 id 集合（skill_cards.source_memory_ids 展开）。
 * candidateIds 给定时下推过滤（仅取与候选有交集的卡），空数组直接跳过查询。
 */
export async function loadSkillSourceIds(
  db: SkillSourceDb,
  bankIds: string[],
  candidateIds?: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (bankIds.length === 0) return out;
  if (candidateIds !== undefined && candidateIds.length === 0) return out;
  const where =
    candidateIds === undefined
      ? inArray(skillCards.bankId, bankIds)
      : and(
          inArray(skillCards.bankId, bankIds),
          jsonbArrayIntersectsSql(skillCards.sourceMemoryIds, candidateIds),
        );
  const rows = await db
    .select({ sourceMemoryIds: skillCards.sourceMemoryIds })
    .from(skillCards)
    .where(where);
  for (const row of rows) {
    for (const id of stringIds(row.sourceMemoryIds)) out.add(id);
  }
  return out;
}

/**
 * 候选中被观察吸收（observations.source_ids 引用）的源记忆 id 集合。
 * preferObservations 过滤与 dedup 吸收对豁免共用此单点；
 * candidateIds 须非空，调用方自行判空。
 */
export async function loadAbsorbedFactIds(
  db: SkillSourceDb,
  bankIds: string[],
  candidateIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (bankIds.length === 0 || candidateIds.length === 0) return out;
  const rows = await db
    .select({ sourceIds: observations.sourceIds })
    .from(observations)
    .where(
      and(
        inArray(observations.bankId, bankIds),
        jsonbArrayIntersectsSql(observations.sourceIds, candidateIds),
      ),
    );
  for (const row of rows) {
    for (const id of stringIds(row.sourceIds)) out.add(id);
  }
  return out;
}

/** 吸收对：窗口内观察 id → 它引用的窗口内源记忆 id */
export interface AbsorptionPair {
  obsId: string;
  factId: string;
}

/**
 * 候选窗口内部的吸收对（观察本身在候选内且 source_ids 引用的源也在候选内）。
 * dedup 豁免据此只保护真正的「事实+吸收它的观察」对，
 * 不波及无关观察；candidateIds 须非空，调用方自行判空。
 */
export async function loadAbsorptionPairs(
  db: SkillSourceDb,
  bankIds: string[],
  candidateIds: string[],
): Promise<AbsorptionPair[]> {
  if (bankIds.length === 0 || candidateIds.length === 0) return [];
  const candidateSet = new Set(candidateIds);
  const rows = await db
    .select({
      id: observations.id,
      sourceIds: observations.sourceIds,
    })
    .from(observations)
    .where(
      and(
        inArray(observations.bankId, bankIds),
        inArray(observations.id, candidateIds),
        jsonbArrayIntersectsSql(observations.sourceIds, candidateIds),
      ),
    );
  const pairs: AbsorptionPair[] = [];
  for (const row of rows) {
    for (const factId of stringIds(row.sourceIds)) {
      if (candidateSet.has(factId)) {
        pairs.push({ obsId: row.id, factId });
      }
    }
  }
  return pairs;
}

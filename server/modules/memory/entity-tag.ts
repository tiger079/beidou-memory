import { eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { entities as entitiesTable } from '@server/database/schema';
import { coerceStringArray } from './ai.service';

/** 实体打标的最小查询面（兼容 db 与事务 tx） */
export type EntityTagDb = Pick<PostgresJsDatabase, 'select'>;

/**
 * 观察实体打标：只保留名称或别名（≥2 字符）出现在文本中的实体，
 * 避免整段输入的实体全集污染单条观察。
 */
export function filterEntitiesInText(
  text: string,
  candidates: string[],
  entityRows: { name: string; aliases: unknown }[],
): string[] {
  const candidateSet = new Set(candidates);
  const matched = new Set<string>();
  for (const row of entityRows) {
    if (!candidateSet.has(row.name)) continue;
    const names: string[] = [row.name, ...coerceStringArray(row.aliases)];
    if (names.some((name: string) => name.length >= 2 && text.includes(name))) {
      matched.add(row.name);
    }
  }
  return [...matched];
}

/** 给定候选实体名，按文本出现过滤打标 */
export async function tagEntities(
  db: EntityTagDb,
  bankId: string,
  text: string,
  candidates: string[],
): Promise<string[]> {
  if (candidates.length === 0 || text.length === 0) return [];
  const rows = await db
    .select({ name: entitiesTable.name, aliases: entitiesTable.aliases })
    .from(entitiesTable)
    .where(eq(entitiesTable.bankId, bankId));
  return filterEntitiesInText(text, candidates, rows);
}

/** 无候选集时以该库全部实体为候选（回填/兜底用） */
export async function tagEntitiesFromBank(
  db: EntityTagDb,
  bankId: string,
  text: string,
): Promise<string[]> {
  if (text.length === 0) return [];
  const rows = await db
    .select({ name: entitiesTable.name, aliases: entitiesTable.aliases })
    .from(entitiesTable)
    .where(eq(entitiesTable.bankId, bankId));
  return filterEntitiesInText(
    text,
    rows.map((row: { name: string }) => row.name),
    rows,
  );
}
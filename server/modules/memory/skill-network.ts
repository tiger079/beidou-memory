import { and, eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  entities as entitiesTable,
  relations as relationsTable,
} from '@server/database/schema';
import { tagEntitiesFromBank } from './entity-tag';

type SkillNetworkTx = Pick<PostgresJsDatabase, 'select' | 'insert' | 'update'>;

export interface SkillNetworkTagResult {
  entities: string[];
  entityRegistered: boolean;
  relationsInserted: number;
}

/**
 * 技能卡接入关系网：注册卡名实体，来源事实打标为
 * [卡名] ∪ 正文命中实体，并为每个命中实体补「卡名→实体」关系边（查重幂等）。
 */
export async function tagSkillCardNetwork(
  tx: SkillNetworkTx,
  bankId: string,
  cardName: string,
  content: string,
  occurredAt: Date | null,
): Promise<SkillNetworkTagResult> {
  const bodyEntities: string[] = (
    await tagEntitiesFromBank(tx, bankId, content)
  ).filter((name: string) => name !== cardName);
  const tagged: string[] = [cardName, ...bodyEntities];

  const inserted = await tx
    .insert(entitiesTable)
    .values({ bankId, name: cardName, aliases: [] as string[] })
    .onConflictDoNothing({
      target: [entitiesTable.bankId, entitiesTable.name],
    })
    .returning({ id: entitiesTable.id });

  let relationsInserted = 0;
  for (const dst of bodyEntities) {
    const existing = await tx
      .select({ id: relationsTable.id })
      .from(relationsTable)
      .where(
        and(
          eq(relationsTable.bankId, bankId),
          eq(relationsTable.src, cardName),
          eq(relationsTable.dst, dst),
          eq(relationsTable.relation, '关联'),
        ),
      )
      .limit(1);
    if (existing.length > 0) continue;
    await tx.insert(relationsTable).values({
      bankId,
      src: cardName,
      dst,
      relation: '关联',
      relationType: 'related_to',
      linkFamily: 'entity',
      validFrom: occurredAt,
    });
    relationsInserted += 1;
  }

  return {
    entities: tagged,
    entityRegistered: inserted.length > 0,
    relationsInserted,
  };
}

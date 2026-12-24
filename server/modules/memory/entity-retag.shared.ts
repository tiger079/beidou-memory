/**
 * 记忆归并后的实体重打标共享原语：keep 行既有实体 ∪ drop 行实体作为候选集，
 * 经 tagEntities 按归并后的新正文二次过滤（只收窄不新增），供巩固分诊与
 * 离线去重两处 merge 路径复用。
 */
import { eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { observations, worldFacts } from '@server/database/schema';
import { coerceStringArray } from './ai.service';
import { tagEntities } from './entity-tag';

/** 归并后记忆的实体打标：keep+drop 实体并集按新正文二次过滤 */
export async function mergedEntities(
  tx: PostgresJsDatabase,
  bankId: string,
  network: 'world_facts' | 'observations',
  keepId: string,
  mergedContent: string,
  dropEntities: string[],
): Promise<string[]> {
  const keepEntities: string[] =
    network === 'world_facts'
      ? coerceStringArray(
          (
            await tx
              .select({ entities: worldFacts.entities })
              .from(worldFacts)
              .where(eq(worldFacts.id, keepId))
          )[0]?.entities,
        )
      : coerceStringArray(
          (
            await tx
              .select({ entities: observations.entities })
              .from(observations)
              .where(eq(observations.id, keepId))
          )[0]?.entities,
        );
  const candidates: string[] = [
    ...new Set([...keepEntities, ...dropEntities]),
  ];
  return tagEntities(tx, bankId, mergedContent, candidates);
}

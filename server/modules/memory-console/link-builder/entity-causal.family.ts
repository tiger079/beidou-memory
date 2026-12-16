/**
 * entity / causal 族构造器：三元组端点打标的记忆两两互联。
 * entity 为无向对（src = LEAST）；causal 为 caused_by 有向边
 * （插件约定 src=原因实体、dst=结果实体，故边方向翻转为 结果记忆 → 原因记忆）。
 * 另含 relations 的 relation_type / link_family 回填（tagRelations）。
 */
import type { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';
import {
  experiences,
  observations,
  relations as relationsTable,
  worldFacts,
} from '@server/database/schema';
import {
  classifyRelation,
  familyOf,
  isLinkFamily,
  isRelationType,
  type LinkFamily,
  type RelationType,
} from '@shared/relation-taxonomy';
import {
  directedEdge,
  normalizeEdge,
  upsertMemoryLinks,
  type LinkEdgeInput,
  type MemoryRef,
} from '../../memory/link-edges.shared';
import { toIsoOrNull } from '../serialize.util';
import {
  ENTITY_RELATION_CONCURRENCY,
  SIDE_PER_TABLE_LIMIT,
  SIDE_TOTAL_LIMIT,
  runBatched,
  type RelationRow,
} from './link-builder.shared';

/** A0：回填存量 relations 的 relation_type / link_family（只处理 IS NULL 行） */
export async function tagRelations(
  db: PostgresJsDatabase,
  logger: Logger,
): Promise<number> {
  // 纠偏：旧版分类器不识别 caused_by，存量误归 other/entity 的因果行重打 causes/causal
  const corrected = await db.execute(sql`
    UPDATE relations
    SET relation_type = 'causes', link_family = 'causal',
        _updated_at = CURRENT_TIMESTAMP
    WHERE relation ~* '\mcaused[_ ]+by\M'
      AND relation_type = 'other'
    RETURNING id
  `);
  const correctedRows: unknown[] = Array.isArray(corrected)
    ? Array.isArray(corrected[0])
      ? (corrected[corrected.length - 1] as unknown as unknown[])
      : (corrected as unknown as unknown[])
    : [];
  if (correctedRows.length > 0) {
    logger.log(
      `链接层：caused_by 误分类纠偏 ${correctedRows.length} 行（other/entity → causes/causal）`,
    );
  }
  const rows = await db
    .select({ id: relationsTable.id, relation: relationsTable.relation })
    .from(relationsTable)
    .where(isNull(relationsTable.relationType));
  if (rows.length === 0) return 0;

  const groups = new Map<
    string,
    { type: RelationType; family: LinkFamily; ids: string[] }
  >();
  for (const row of rows) {
    const type: RelationType = classifyRelation(row.relation);
    const family: LinkFamily = familyOf(type);
    const key = `${type}|${family}`;
    const group = groups.get(key);
    if (group) group.ids.push(row.id);
    else groups.set(key, { type, family, ids: [row.id] });
  }

  let tagged = 0;
  for (const group of groups.values()) {
    await db
      .update(relationsTable)
      .set({ relationType: group.type, linkFamily: group.family })
      .where(inArray(relationsTable.id, group.ids));
    tagged += group.ids.length;
  }
  logger.log(
    `链接层：relations 谓语回填 ${tagged} 行（分 ${groups.size} 个类型批次）`,
  );
  return tagged;
}

export async function buildRelationEdges(
  db: PostgresJsDatabase,
  logger: Logger,
  bankId: string,
  targetFamily: 'entity' | 'causal',
  sinceIso: string | null,
): Promise<number> {
  const rows: RelationRow[] = await db
    .select({
      src: relationsTable.src,
      dst: relationsTable.dst,
      relation: relationsTable.relation,
      relationType: relationsTable.relationType,
      linkFamily: relationsTable.linkFamily,
      validFrom: relationsTable.validFrom,
    })
    .from(relationsTable)
    .where(
      sinceIso === null
        ? eq(relationsTable.bankId, bankId)
        : and(
            eq(relationsTable.bankId, bankId),
            gte(relationsTable.createdAt, new Date(sinceIso)),
          ),
    );
  const candidates: RelationRow[] = rows.filter(
    (row: RelationRow) =>
      familyOfRelation(row.linkFamily, row.relationType, row.relation) ===
      targetFamily,
  );
  logger.log(
    `链接层：库 ${bankId} 族 ${targetFamily} 候选关系 ${candidates.length} / ${rows.length}`,
  );
  if (candidates.length === 0) return 0;

  let written = 0;
  let failed = 0;
  let firstError: string | null = null;
  await runBatched(
    candidates,
    ENTITY_RELATION_CONCURRENCY,
    async (row: RelationRow) => {
      const srcEntity: string = row.src;
      const dstEntity: string = row.dst;
      if (!srcEntity || !dstEntity || srcEntity === dstEntity) return;
      try {
        const [srcMemories, dstMemories] = await Promise.all([
          taggedMemories(db, bankId, srcEntity),
          taggedMemories(db, bankId, dstEntity),
        ]);
        if (srcMemories.length === 0 || dstMemories.length === 0) return;

        const validFrom: string | null = toIsoOrNull(row.validFrom);
        const edges: LinkEdgeInput[] = [];
        for (const a of srcMemories) {
          for (const b of dstMemories) {
            if (a.id === b.id) continue;
            // causal 族：插件约定 src=原因实体、dst=结果实体，
            // caused_by 边语义 src=结果记忆 → dst=原因记忆，翻转端点
            edges.push(
              targetFamily === 'causal'
                ? directedEdge(b, a, 'caused_by', row.relation, 1.0, validFrom)
                : normalizeEdge(a, b, 'entity', row.relation, 1.0, validFrom),
            );
          }
        }
        written += await upsertMemoryLinks(db, bankId, edges);
      } catch (error) {
        failed += 1;
        const message =
          error instanceof Error ? error.message : String(error);
        if (firstError === null) firstError = message;
        logger.warn(
          `链接层：${targetFamily} 边失败（库 ${bankId}，${srcEntity} → ${dstEntity}）：${message}`,
        );
      }
    },
  );
  if (failed > 0) {
    logger.warn(
      `链接层：库 ${bankId} 族 ${targetFamily} 有 ${failed} 条关系处理失败`,
    );
    throw new Error(
      `${targetFamily} 族 ${failed}/${candidates.length} 条关系处理失败，` +
        `已写入 ${written} 条边；首错：${firstError ?? '未知'}`,
    );
  }
  return written;
}

/**
 * 实体打标命中的记忆：三表分别取最新 N 条，合并后截断至每侧上限。
 * ORDER BY 带 id 次级键：同秒批量入库行 created_at 大量并列，无次级键时
 * LIMIT 截断每次取到不同端点集合，导致 entity/causal 重跑不幂等
 */
async function taggedMemories(
  db: PostgresJsDatabase,
  bankId: string,
  entityName: string,
): Promise<MemoryRef[]> {
  const names: string[] = [entityName];
  const lowered: string = entityName.toLowerCase();
  if (lowered !== entityName) names.push(lowered);
  const nameArray = sql`ARRAY[${sql.join(
    names.map((name: string) => sql`${name}`),
    sql`, `,
  )}]::text[]`;

  const [factRows, expRows, obsRows] = await Promise.all([
    db
      .select({ id: worldFacts.id })
      .from(worldFacts)
      .where(
        and(
          eq(worldFacts.bankId, bankId),
          sql`entities ??| ${nameArray}`,
        ),
      )
      .orderBy(desc(worldFacts.createdAt), desc(worldFacts.id))
      .limit(SIDE_PER_TABLE_LIMIT),
    db
      .select({ id: experiences.id })
      .from(experiences)
      .where(
        and(
          eq(experiences.bankId, bankId),
          sql`entities ??| ${nameArray}`,
        ),
      )
      .orderBy(desc(experiences.createdAt), desc(experiences.id))
      .limit(SIDE_PER_TABLE_LIMIT),
    db
      .select({ id: observations.id })
      .from(observations)
      .where(
        and(
          eq(observations.bankId, bankId),
          sql`entities ??| ${nameArray}`,
        ),
      )
      .orderBy(desc(observations.createdAt), desc(observations.id))
      .limit(SIDE_PER_TABLE_LIMIT),
  ]);

  const seen = new Set<string>();
  const merged: MemoryRef[] = [];
  const push = (rows: { id: string }[], network: string): void => {
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      merged.push({ id: row.id, network });
    }
  };
  push(factRows, 'world_fact');
  push(expRows, 'experience');
  push(obsRows, 'observation');
  return merged.slice(0, SIDE_TOTAL_LIMIT);
}

function familyOfRelation(
  linkFamily: string | null,
  relationType: string | null,
  relation: string,
): LinkFamily {
  if (linkFamily !== null && isLinkFamily(linkFamily)) return linkFamily;
  if (relationType !== null && isRelationType(relationType)) {
    return familyOf(relationType);
  }
  return familyOf(classifyRelation(relation));
}

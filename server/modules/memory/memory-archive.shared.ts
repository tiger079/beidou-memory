/**
 * v1.23.0 撤回存边共享原语：删除记忆行前捕获其全部端点边（四族）并删边，
 * 描述符与原行快照落 invalidated_memory_units，供还原接口重建。
 * 同时修掉存量「删行不删边」的悬空边缺陷——召回图通道不再读到死端点。
 */
import { eq, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  experiences,
  invalidatedMemoryUnits,
  memoryLinks,
  observations,
  worldFacts,
} from '@server/database/schema';
import type { ArchivedLinkDescriptor } from '@shared/api.interface';
import { isLinkType, type LinkType } from '@shared/relation-taxonomy';
import { upsertMemoryLinks, type LinkEdgeInput } from './link-edges.shared';
import { bm25TermsOf } from './bm25-tokenize';
import { toIsoOrNull } from '@server/common/utils/serialize';

type DbLike = PostgresJsDatabase | Parameters<
  Parameters<PostgresJsDatabase['transaction']>[0]
>[0];

/** 捕获该记忆全部端点边并删除，返回描述符（撤回行 causal_links 落库用） */
export async function captureAndDeleteLinks(
  db: DbLike,
  bankId: string,
  memoryId: string,
): Promise<ArchivedLinkDescriptor[]> {
  const rows = await db
    .select({
      id: memoryLinks.id,
      srcId: memoryLinks.srcMemoryId,
      dstId: memoryLinks.dstMemoryId,
      srcNetwork: memoryLinks.srcNetwork,
      dstNetwork: memoryLinks.dstNetwork,
      linkType: memoryLinks.linkType,
      family: memoryLinks.linkFamily,
      relation: memoryLinks.relation,
      weight: memoryLinks.weight,
      validFrom: memoryLinks.validFrom,
    })
    .from(memoryLinks)
    .where(
      sql`bank_id = ${bankId}
        AND (src_memory_id = ${memoryId}::uuid
          OR dst_memory_id = ${memoryId}::uuid)`,
    );
  if (rows.length === 0) return [];
  await db
    .delete(memoryLinks)
    .where(
      sql`bank_id = ${bankId}
        AND (src_memory_id = ${memoryId}::uuid
          OR dst_memory_id = ${memoryId}::uuid)`,
    );
  return rows.map((row): ArchivedLinkDescriptor => ({
    srcId: row.srcId,
    dstId: row.dstId,
    srcNetwork: row.srcNetwork,
    dstNetwork: row.dstNetwork,
    linkType: row.linkType,
    family: row.family,
    relation: row.relation,
    weight: row.weight,
    validFrom: toIsoOrNull(row.validFrom),
  }));
}

/** 原行完整快照（还原必需；embedding 由 DB 触发器重建，不入快照） */
export async function capturePreimage(
  db: DbLike,
  sourceTable: string,
  sourceId: string,
): Promise<Record<string, unknown> | null> {
  if (sourceTable === 'world_facts') {
    const rows = await db
      .select()
      .from(worldFacts)
      .where(eq(worldFacts.id, sourceId));
    return rows.length > 0 ? factPreimage(rows[0]) : null;
  }
  if (sourceTable === 'experiences') {
    const rows = await db
      .select()
      .from(experiences)
      .where(eq(experiences.id, sourceId));
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: row.id,
      bankId: row.bankId,
      content: row.content,
      agent: row.agent,
      taskId: row.taskId,
      occurredAt: toIsoOrNull(row.occurredAt),
      entities: row.entities,
      refId: row.refId,
      createdAt: toIsoOrNull(row.createdAt),
    };
  }
  if (sourceTable === 'observations') {
    const rows = await db
      .select()
      .from(observations)
      .where(eq(observations.id, sourceId));
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: row.id,
      bankId: row.bankId,
      statement: row.statement,
      confidence: row.confidence,
      evidence: row.evidence,
      proofCount: row.proofCount,
      sourceIds: row.sourceIds,
      entities: row.entities,
      occurredAt: toIsoOrNull(row.occurredAt),
      createdAt: toIsoOrNull(row.createdAt),
    };
  }
  return null;
}

function factPreimage(
  row: typeof worldFacts.$inferSelect,
): Record<string, unknown> {
  return {
    id: row.id,
    bankId: row.bankId,
    content: row.content,
    source: row.source,
    occurredAt: toIsoOrNull(row.occurredAt),
    entities: row.entities,
    refId: row.refId,
    datePrecision: row.datePrecision,
    causedBy: row.causedBy,
    createdAt: toIsoOrNull(row.createdAt),
  };
}

const strOf = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback;

const strArrOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

const nullableStrOf = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

const dateOf = (value: unknown): Date | null => {
  const iso = toIsoOrNull(value);
  return iso === null ? null : new Date(iso);
};

/**
 * 还原第一步（事务内）：按 preimage 重插原行（原 id；embedding 触发器重建、
 * bm25Terms 重算）。调用方保证已校验 restorable。
 */
export async function reinsertArchivedRow(
  db: DbLike,
  unit: typeof invalidatedMemoryUnits.$inferSelect,
): Promise<void> {
  const preimage = unit.preimage;
  if (preimage === null || typeof preimage !== 'object') {
    throw new Error('preimage missing');
  }
  const image = preimage as Record<string, unknown>;
  const bankId: string = strOf(image.bankId, unit.bankId);
  if (unit.sourceTable === 'world_facts') {
    const content = strOf(image.content, unit.content);
    await db.insert(worldFacts).values({
      id: unit.sourceId,
      bankId,
      content,
      source: strOf(image.source, 'restored'),
      occurredAt: dateOf(image.occurredAt),
      entities: strArrOf(image.entities),
      bm25Terms: bm25TermsOf(content),
      refId: nullableStrOf(image.refId),
      datePrecision: nullableStrOf(image.datePrecision),
      causedBy: strArrOf(image.causedBy),
      entitiesBackfilledAt: new Date(),
    });
  } else if (unit.sourceTable === 'experiences') {
    const content = strOf(image.content, unit.content);
    await db.insert(experiences).values({
      id: unit.sourceId,
      bankId,
      content,
      agent: strOf(image.agent, 'restored'),
      taskId: nullableStrOf(image.taskId),
      occurredAt: dateOf(image.occurredAt),
      entities: strArrOf(image.entities),
      bm25Terms: bm25TermsOf(content),
      refId: nullableStrOf(image.refId),
      entitiesBackfilledAt: new Date(),
    });
  } else if (unit.sourceTable === 'observations') {
    const statement = strOf(image.statement, unit.content);
    await db.insert(observations).values({
      id: unit.sourceId,
      bankId,
      statement,
      confidence:
        typeof image.confidence === 'number' ? image.confidence : 0.5,
      evidence: strArrOf(image.evidence),
      proofCount: typeof image.proofCount === 'number' ? image.proofCount : 1,
      sourceIds: strArrOf(image.sourceIds),
      entities: strArrOf(image.entities),
      occurredAt: dateOf(image.occurredAt),
      bm25Terms: bm25TermsOf(statement),
      entitiesBackfilledAt: new Date(),
    });
  } else {
    throw new Error(`unknown source table: ${unit.sourceTable}`);
  }
}

/**
 * 还原第二步（事务外，失败不影响还原本身）：按描述符重建边，
 * 任一端点行不存在则丢弃并计数；调用方 try/catch 记 error。
 */
export async function rebuildArchivedLinks(
  db: DbLike,
  unit: typeof invalidatedMemoryUnits.$inferSelect,
): Promise<{ rebuiltLinks: number; droppedLinks: number }> {
  const preimage = unit.preimage;
  const image =
    preimage !== null && typeof preimage === 'object'
      ? (preimage as Record<string, unknown>)
      : {};
  const bankId: string = strOf(image.bankId, unit.bankId);
  const descriptors: ArchivedLinkDescriptor[] = Array.isArray(unit.causalLinks)
    ? (unit.causalLinks as ArchivedLinkDescriptor[])
    : [];
  const endpointIds = [
    ...new Set(
      descriptors.flatMap((edge: ArchivedLinkDescriptor) => [
        edge.srcId,
        edge.dstId,
      ]),
    ),
  ];
  const existing = new Set<string>();
  if (endpointIds.length > 0) {
    const idArray = sql`ARRAY[${sql.join(
      endpointIds.map((id: string) => sql`${id}`),
      sql`, `,
    )}]::uuid[]`;
    const [factRows, expRows, obsRows] = await Promise.all([
      db
        .select({ id: worldFacts.id })
        .from(worldFacts)
        .where(sql`id = ANY(${idArray})`),
      db
        .select({ id: experiences.id })
        .from(experiences)
        .where(sql`id = ANY(${idArray})`),
      db
        .select({ id: observations.id })
        .from(observations)
        .where(sql`id = ANY(${idArray})`),
    ]);
    for (const rows of [factRows, expRows, obsRows]) {
      for (const row of rows) existing.add(row.id);
    }
  }
  const edges: LinkEdgeInput[] = [];
  let dropped = 0;
  for (const descriptor of descriptors) {
    if (
      !existing.has(descriptor.srcId) ||
      !existing.has(descriptor.dstId) ||
      !isLinkType(descriptor.linkType)
    ) {
      dropped += 1;
      continue;
    }
    edges.push({
      srcId: descriptor.srcId,
      dstId: descriptor.dstId,
      srcNetwork: descriptor.srcNetwork,
      dstNetwork: descriptor.dstNetwork,
      linkType: descriptor.linkType as LinkType,
      relation: descriptor.relation,
      weight: descriptor.weight,
      validFrom: descriptor.validFrom,
    });
  }
  const rebuilt = await upsertMemoryLinks(db as PostgresJsDatabase, bankId, edges);
  return { rebuiltLinks: rebuilt, droppedLinks: dropped };
}

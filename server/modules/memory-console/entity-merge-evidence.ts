/**
 * 实体合并证据聚合：一次批量查询后在内存按实体分组，禁止逐成员各查一次。
 * 同时提供前像采集/解析与合并影响预估（口径与 merge 实际改写一致）。
 */
import { and, desc, eq, inArray, or, sql, type Column, type SQL } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  entities,
  experiences,
  observations,
  relations,
  worldFacts,
} from '@server/database/schema';
import { clusterKeyOf } from '@server/modules/memory/entity-merge-tier';
import { sha256Hex } from '@server/modules/memory/memory-primitives';
import { toStrArr } from '@server/common/utils/serialize';
import type {
  EntityMergeImpact,
  EntityMergeMemberEvidence,
  EntityMergeResult,
} from '@shared/api.interface';

export type EvidenceDb = Pick<PostgresJsDatabase, 'select'>;
export type EntityRow = typeof entities.$inferSelect;

/** 单簇证据查询上限（有界，防大库全量取回） */
export const SAMPLE_FETCH_LIMIT = 300;
export const RELATION_FETCH_LIMIT = 400;
/** 每个成员每个网络最多展示的原文样本数 */
export const MEMBER_SAMPLES_PER_NETWORK = 2;
export const SAMPLE_CONTENT_LIMIT = 200;
/** 每个成员最多展示的关系边数 */
export const MEMBER_RELATIONS_LIMIT = 5;
/** 单簇记忆前像规模守卫：超限即截断并标记前像不完整（不可还原） */
export const PREIMAGE_MEMORY_LIMIT = 2000;
/** entity_merge_decisions.cluster_key 列宽 */
export const CLUSTER_KEY_MAX = 64;

/** 簇稳定键：与 clusterKeyOf 同源，超出列宽时退化为 sha256（64 位十六进制） */
export function decisionKeyOf(
  canonical: string,
  variants: string[],
): string {
  const raw = clusterKeyOf(canonical, variants);
  return raw.length <= CLUSTER_KEY_MAX ? raw : sha256Hex(raw);
}

function namesArraySql(names: string[]): SQL {
  const list: SQL = sql.join(
    names.map((name: string) => sql`${name}`),
    sql`, `,
  );
  return sql`ARRAY[${list}]::text[]`;
}

function intersectsSql(column: Column, names: string[]): SQL {
  return sql`${column} ??| ${namesArraySql(names)}`;
}

/** 引用该实体的记忆原文样本：三网络各取最多 2 条，批量查一次再按实体分组 */
export async function loadMemberSamples(
  db: EvidenceDb,
  bankId: string,
  names: string[],
): Promise<Map<string, EntityMergeMemberEvidence['samples']>> {
  const out = new Map<string, EntityMergeMemberEvidence['samples']>();
  if (names.length === 0) return out;
  const nameSet = new Set(names);
  const [factRows, expRows, obsRows] = await Promise.all([
    db
      .select({
        content: worldFacts.content,
        entities: worldFacts.entities,
      })
      .from(worldFacts)
      .where(
        and(
          eq(worldFacts.bankId, bankId),
          intersectsSql(worldFacts.entities, names),
        ),
      )
      .orderBy(desc(worldFacts.createdAt))
      .limit(SAMPLE_FETCH_LIMIT),
    db
      .select({
        content: experiences.content,
        entities: experiences.entities,
      })
      .from(experiences)
      .where(
        and(
          eq(experiences.bankId, bankId),
          intersectsSql(experiences.entities, names),
        ),
      )
      .orderBy(desc(experiences.createdAt))
      .limit(SAMPLE_FETCH_LIMIT),
    db
      .select({
        content: observations.statement,
        entities: observations.entities,
      })
      .from(observations)
      .where(
        and(
          eq(observations.bankId, bankId),
          intersectsSql(observations.entities, names),
        ),
      )
      .orderBy(desc(observations.createdAt))
      .limit(SAMPLE_FETCH_LIMIT),
  ]);

  const used = new Map<string, number>();
  const pushRows = (
    rows: { content: string; entities: unknown }[],
    network: string,
  ): void => {
    for (const row of rows) {
      const content: string =
        row.content.length > SAMPLE_CONTENT_LIMIT
          ? row.content.slice(0, SAMPLE_CONTENT_LIMIT)
          : row.content;
      for (const name of toStrArr(row.entities)) {
        if (!nameSet.has(name)) continue;
        const key = `${name}\u0001${network}`;
        const count = used.get(key) ?? 0;
        if (count >= MEMBER_SAMPLES_PER_NETWORK) continue;
        used.set(key, count + 1);
        const bucket = out.get(name) ?? [];
        bucket.push({ network, content });
        out.set(name, bucket);
      }
    }
  };
  pushRows(factRows, 'world_facts');
  pushRows(expRows, 'experiences');
  pushRows(obsRows, 'observations');
  return out;
}

/** 该实体参与的关系边样本：批量查一次再按端点分组，每成员最多 5 条 */
export async function loadMemberRelations(
  db: EvidenceDb,
  bankId: string,
  names: string[],
): Promise<Map<string, EntityMergeMemberEvidence['relations']>> {
  const out = new Map<string, EntityMergeMemberEvidence['relations']>();
  if (names.length === 0) return out;
  const nameSet = new Set(names);
  const rows = await db
    .select({
      src: relations.src,
      dst: relations.dst,
      relation: relations.relation,
    })
    .from(relations)
    .where(
      and(
        eq(relations.bankId, bankId),
        or(
          inArray(relations.src, names),
          inArray(relations.dst, names),
        ),
      ),
    )
    .orderBy(desc(relations.createdAt))
    .limit(RELATION_FETCH_LIMIT);

  const push = (
    name: string,
    direction: 'out' | 'in',
    relation: string,
    peer: string,
  ): void => {
    const bucket = out.get(name) ?? [];
    if (bucket.length >= MEMBER_RELATIONS_LIMIT) return;
    bucket.push({ direction, relation, peer });
    out.set(name, bucket);
  };
  for (const row of rows) {
    if (!nameSet.has(row.src) && !nameSet.has(row.dst)) continue;
    if (row.src === row.dst) {
      push(row.src, 'out', row.relation, row.dst);
      continue;
    }
    if (nameSet.has(row.src)) push(row.src, 'out', row.relation, row.dst);
    if (nameSet.has(row.dst)) push(row.dst, 'in', row.relation, row.src);
  }
  return out;
}

export interface MergeImpactInput {
  canonical: string;
  variants: string[];
  canonicalRow: EntityRow | undefined;
  variantRows: EntityRow[];
  cardNames: Set<string>;
}

interface RelationProbeRow {
  src: string;
  dst: string;
  relation: string;
}

/**
 * 合并影响预估：口径与 merge 实际改写一致——
 * 去重只在「端点含规范名或变体」的边之间可能发生（改写后端点必定是其一）。
 */
export async function loadMergeImpact(
  db: EvidenceDb,
  bankId: string,
  input: MergeImpactInput,
): Promise<EntityMergeImpact> {
  const zero: EntityMergeImpact = {
    entitiesToDelete: 0,
    relationsToRewrite: 0,
    relationsToDedup: 0,
    memoriesToRetag: 0,
    aliasesAfter: 0,
  };
  if (input.canonicalRow === undefined || input.variants.length === 0) {
    return zero;
  }
  const canonical = input.canonical;
  const nameMap = new Map<string, string>(
    input.variants.map((name: string) => [name, canonical]),
  );
  const probeNames = [canonical, ...input.variants];
  const relRows: RelationProbeRow[] = await db
    .select({
      src: relations.src,
      dst: relations.dst,
      relation: relations.relation,
    })
    .from(relations)
    .where(
      and(
        eq(relations.bankId, bankId),
        or(
          inArray(relations.src, probeNames),
          inArray(relations.dst, probeNames),
        ),
      ),
    )
    .orderBy(relations.createdAt, relations.id);

  const seen = new Set<string>();
  const touched: RelationProbeRow[] = [];
  for (const row of relRows) {
    if (nameMap.has(row.src) || nameMap.has(row.dst)) {
      touched.push(row);
      continue;
    }
    seen.add(`${row.src}|${row.dst}|${row.relation}`);
  }
  let relationsToRewrite = 0;
  let relationsToDedup = 0;
  for (const row of touched) {
    const src = nameMap.get(row.src) ?? row.src;
    const dst = nameMap.get(row.dst) ?? row.dst;
    if (src === dst) {
      relationsToDedup += 1;
      continue;
    }
    const key = `${src}|${dst}|${row.relation}`;
    if (seen.has(key)) {
      relationsToDedup += 1;
      continue;
    }
    seen.add(key);
    relationsToRewrite += 1;
  }

  const [factCount, expCount, obsCount] = await Promise.all([
    countTagged(db, worldFacts, bankId, input.variants),
    countTagged(db, experiences, bankId, input.variants),
    countTagged(db, observations, bankId, input.variants),
  ]);

  const aliasSet = new Set<string>(toStrArr(input.canonicalRow.aliases));
  for (const row of input.variantRows) {
    aliasSet.add(row.name);
    for (const alias of toStrArr(row.aliases)) {
      if (alias !== canonical) aliasSet.add(alias);
    }
  }
  aliasSet.delete(canonical);
  for (const alias of [...aliasSet]) {
    if (input.cardNames.has(alias.trim().toLowerCase())) aliasSet.delete(alias);
  }

  return {
    entitiesToDelete: input.variantRows.length,
    relationsToRewrite,
    relationsToDedup,
    memoriesToRetag: factCount + expCount + obsCount,
    aliasesAfter: aliasSet.size,
  };
}

async function countTagged(
  db: EvidenceDb,
  table: typeof worldFacts | typeof experiences | typeof observations,
  bankId: string,
  variantNames: string[],
): Promise<number> {
  const rows = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(table)
    .where(
      and(
        eq(table.bankId, bankId),
        intersectsSql(table.entities, variantNames),
      ),
    );
  return rows[0]?.value ?? 0;
}

export interface PreimageEntity {
  name: string;
  aliases: string[];
}

export interface PreimageRelationRewrite {
  id: string;
  src: string;
  dst: string;
}

export interface PreimageRelationDeleted {
  src: string;
  dst: string;
  relation: string;
  relationType: string | null;
  linkFamily: string | null;
  weight: number | null;
  validFrom: string | null;
}

export interface PreimageMemory {
  network: string;
  id: string;
  entities: string[];
}

export interface EntityMergePreimage {
  /** 合并前规范名自身的别名（还原时需回滚，否则变体名会残留在 aliases 里） */
  canonicalAliases: string[];
  entities: PreimageEntity[];
  relationsRewritten: PreimageRelationRewrite[];
  relationsDeleted: PreimageRelationDeleted[];
  memories: PreimageMemory[];
}

/** 三网络 entities 数组前像：超 2000 行截断并标记不完整（此时不可还原） */
export async function loadMemoryPreimage(
  db: EvidenceDb,
  bankId: string,
  variantNames: string[],
): Promise<{ memories: PreimageMemory[]; complete: boolean }> {
  if (variantNames.length === 0) return { memories: [], complete: true };
  const limit = PREIMAGE_MEMORY_LIMIT + 1;
  const [factRows, expRows, obsRows] = await Promise.all([
    db
      .select({ id: worldFacts.id, entities: worldFacts.entities })
      .from(worldFacts)
      .where(
        and(
          eq(worldFacts.bankId, bankId),
          intersectsSql(worldFacts.entities, variantNames),
        ),
      )
      .orderBy(worldFacts.createdAt, worldFacts.id)
      .limit(limit),
    db
      .select({ id: experiences.id, entities: experiences.entities })
      .from(experiences)
      .where(
        and(
          eq(experiences.bankId, bankId),
          intersectsSql(experiences.entities, variantNames),
        ),
      )
      .orderBy(experiences.createdAt, experiences.id)
      .limit(limit),
    db
      .select({ id: observations.id, entities: observations.entities })
      .from(observations)
      .where(
        and(
          eq(observations.bankId, bankId),
          intersectsSql(observations.entities, variantNames),
        ),
      )
      .orderBy(observations.createdAt, observations.id)
      .limit(limit),
  ]);
  type PreimageRow = { id: string; entities: unknown };
  const all: PreimageMemory[] = [
    ...factRows.map((row: PreimageRow) => ({
      network: 'world_facts',
      id: row.id,
      entities: toStrArr(row.entities),
    })),
    ...expRows.map((row: PreimageRow) => ({
      network: 'experiences',
      id: row.id,
      entities: toStrArr(row.entities),
    })),
    ...obsRows.map((row: PreimageRow) => ({
      network: 'observations',
      id: row.id,
      entities: toStrArr(row.entities),
    })),
  ];
  if (all.length > PREIMAGE_MEMORY_LIMIT) {
    return {
      memories: all.slice(0, PREIMAGE_MEMORY_LIMIT),
      complete: false,
    };
  }
  return { memories: all, complete: true };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function nullableStringOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function intOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** jsonb 前像解析：结构与写入时一致才可还原，否则视为无前像 */
export function parsePreimage(value: unknown): EntityMergePreimage | null {
  if (!isRecord(value)) return null;
  const entitiesRaw = value['entities'];
  const rewrittenRaw = value['relationsRewritten'];
  const deletedRaw = value['relationsDeleted'];
  const memoriesRaw = value['memories'];
  if (
    !Array.isArray(entitiesRaw) ||
    !Array.isArray(rewrittenRaw) ||
    !Array.isArray(deletedRaw) ||
    !Array.isArray(memoriesRaw)
  ) {
    return null;
  }
  const parsedEntities: PreimageEntity[] = entitiesRaw.map(
    (item: unknown) => ({
      name: isRecord(item) ? stringOf(item['name']) : '',
      aliases: isRecord(item) ? toStrArr(item['aliases']) : [],
    }),
  );
  const parsedRewritten: PreimageRelationRewrite[] = rewrittenRaw.map(
    (item: unknown) => ({
      id: isRecord(item) ? stringOf(item['id']) : '',
      src: isRecord(item) ? stringOf(item['src']) : '',
      dst: isRecord(item) ? stringOf(item['dst']) : '',
    }),
  );
  const parsedDeleted: PreimageRelationDeleted[] = deletedRaw.map(
    (item: unknown) => ({
      src: isRecord(item) ? stringOf(item['src']) : '',
      dst: isRecord(item) ? stringOf(item['dst']) : '',
      relation: isRecord(item) ? stringOf(item['relation']) : '',
      relationType: isRecord(item)
        ? nullableStringOf(item['relationType'])
        : null,
      linkFamily: isRecord(item) ? nullableStringOf(item['linkFamily']) : null,
      weight: isRecord(item) && typeof item['weight'] === 'number'
        ? item['weight']
        : null,
      validFrom: isRecord(item) ? nullableStringOf(item['validFrom']) : null,
    }),
  );
  const parsedMemories: PreimageMemory[] = memoriesRaw.map(
    (item: unknown) => ({
      network: isRecord(item) ? stringOf(item['network']) : '',
      id: isRecord(item) ? stringOf(item['id']) : '',
      entities: isRecord(item) ? toStrArr(item['entities']) : [],
    }),
  );
  return {
    canonicalAliases: isRecord(value)
      ? toStrArr(value['canonicalAliases'])
      : [],
    entities: parsedEntities,
    relationsRewritten: parsedRewritten,
    relationsDeleted: parsedDeleted,
    memories: parsedMemories,
  };
}

/** 裁决行 result 列解析（旧行可能为空） */
export function parseMergeResult(value: unknown): EntityMergeResult | null {
  if (!isRecord(value)) return null;
  return {
    entitiesMerged: intOf(value['entitiesMerged']),
    relationsRewritten: intOf(value['relationsRewritten']),
    relationsDeduped: intOf(value['relationsDeduped']),
    memoriesRetagged: intOf(value['memoriesRetagged']),
  };
}

/** 前像中 removedAt/validFrom 等时间列回填用（ISO → Date） */
export function toDateOrNull(value: string | null): Date | null {
  if (value === null) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

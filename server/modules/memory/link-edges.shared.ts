/**
 * 链接层共享原语：memory_links 边写入的统一口径。
 * 离线全量构造（LinkBuilderService）与 retain 增量建边（LinkIncrementalService）
 * 必须共用同一套规范化 / upsert / kNN 实现，避免两条路径产出不一致的边。
 */
import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { familyOfLinkType, type LinkType } from '@shared/relation-taxonomy';

/** 业务时区（temporal 族同业务日判定共用） */
export const BUSINESS_TIMEZONE = 'Asia/Shanghai';

/** 每锚点取回近邻条数（多取 1 条用于剔除自身） */
export const NEIGHBOR_FETCH_LIMIT = 3;

/** 单条 INSERT 的 value 组数上限 */
export const UPSERT_CHUNK = 400;

/** temporal 权重衰减时间常数（30 天）与权重下限 */
export const TEMPORAL_DECAY_DAYS = 30;
export const TEMPORAL_WEIGHT_FLOOR = 0.1;

/**
 * v1.23.0 temporal 边权重：exp(-Δt/30d)，下限 0.1。
 * 相邻两条记忆发生时间越近权重越高；任一时间缺失时回退 1.0。
 */
export function temporalWeightOf(
  aIso: string | null,
  bIso: string | null,
): number {
  if (aIso === null || bIso === null) return 1.0;
  const deltaDays: number =
    Math.abs(new Date(aIso).getTime() - new Date(bIso).getTime()) /
    (24 * 3600 * 1000);
  const weight: number = Math.exp(-deltaDays / TEMPORAL_DECAY_DAYS);
  return Math.round(Math.max(TEMPORAL_WEIGHT_FLOOR, weight) * 10000) / 10000;
}

export interface MemoryRef {
  id: string;
  network: string;
}

export interface NewMemoryRef {
  id: string;
  network: 'world_fact' | 'experience' | 'observation';
  /** ISO 字符串；null 表示无发生时间（跳过 temporal，semantic 不受影响） */
  occurredAt: string | null;
  /** 降级块占位行的 content_refs 引用 id（仅降级行携带，供审计 detail 追溯重试） */
  refId?: string;
  /** v1.23.0 原因描述（仅 world_fact 携带）；命中原因事实时产 caused_by 有向边 */
  causedBy?: string[];
  /**
   * 跳过 semantic 族：降级原文行的 content 是占位符，
   * DB 触发器据其生成的向量不代表真实语义，据此连边会产生噪声。
   * temporal 族只依赖发生时间，不受影响。
   */
  skipSemantic?: boolean;
}

export interface SemanticNeighbor {
  id: string;
  network: string;
  distance: number;
}

export interface LinkEdgeInput {
  srcId: string;
  dstId: string;
  srcNetwork: string;
  dstNetwork: string;
  /** v1.23.0 七型边类型（唯一索引维度）；family 由 familyOfLinkType 派生 */
  linkType: LinkType;
  relation: string | null;
  weight: number;
  validFrom: string | null;
}

/** 无序对规范化（uuid 文本序），供 temporal/semantic/entity 无向族使用 */
export function normalizeEdge(
  a: MemoryRef,
  b: MemoryRef,
  linkType: LinkType,
  relation: string | null,
  weight: number,
  validFrom: string | null,
): LinkEdgeInput {
  const swap: boolean = a.id > b.id;
  return {
    srcId: swap ? b.id : a.id,
    dstId: swap ? a.id : b.id,
    srcNetwork: swap ? b.network : a.network,
    dstNetwork: swap ? a.network : b.network,
    linkType,
    relation,
    weight,
    validFrom,
  };
}

/** 有向边（v1.23.0）：保留 src→dst 方向，caused_by 族 src=结果记忆 dst=原因记忆 */
export function directedEdge(
  src: MemoryRef,
  dst: MemoryRef,
  linkType: LinkType,
  relation: string | null,
  weight: number,
  validFrom: string | null,
): LinkEdgeInput {
  return {
    srcId: src.id,
    dstId: dst.id,
    srcNetwork: src.network,
    dstNetwork: dst.network,
    linkType,
    relation,
    weight,
    validFrom,
  };
}

/** 统一 upsert：冲突目标为唯一表达式索引，重复执行只刷新 weight/valid_from */
export async function upsertMemoryLinks(
  db: PostgresJsDatabase,
  bankId: string,
  edges: LinkEdgeInput[],
): Promise<number> {
  if (edges.length === 0) return 0;
  const deduped = new Map<string, LinkEdgeInput>();
  for (const edge of edges) {
    // relation 首尾空白归一：否则「巡检对象」与「 巡检对象」同批冲突，
    // ON CONFLICT DO UPDATE 二次影响同一行报 21000
    const relation: string | null =
      edge.relation === null ? null : edge.relation.trim() || null;
    const normalized: LinkEdgeInput = { ...edge, relation };
    const key = `${edge.srcId}|${edge.dstId}|${edge.linkType}|${relation ?? ''}`;
    const prev = deduped.get(key);
    if (!prev || normalized.weight >= prev.weight) deduped.set(key, normalized);
  }
  const values: LinkEdgeInput[] = [...deduped.values()];

  let written = 0;
  let badRows = 0;
  let firstBadError: unknown = null;
  for (let offset = 0; offset < values.length; offset += UPSERT_CHUNK) {
    const chunk = values.slice(offset, offset + UPSERT_CHUNK);
    try {
      written += await upsertChunk(db, bankId, chunk);
    } catch (error) {
      // 批失败降级逐行：坏行跳过计数，好行照常落库（不让个别行炸掉整批）
      for (const edge of chunk) {
        try {
          written += await upsertChunk(db, bankId, [edge]);
        } catch (rowError) {
          badRows += 1;
          if (firstBadError === null) firstBadError = rowError;
        }
      }
    }
  }
  if (badRows > 0) {
    const message =
      firstBadError instanceof Error
        ? firstBadError.message
        : String(firstBadError);
    throw new Error(
      `upsert ${badRows}/${values.length} 行失败（已写入 ${written} 行）：${message}`,
    );
  }
  return written;
}

async function upsertChunk(
  db: PostgresJsDatabase,
  bankId: string,
  chunk: LinkEdgeInput[],
): Promise<number> {
  const tuples = sql.join(
    chunk.map(
      (edge: LinkEdgeInput) => sql`(${bankId}::uuid,
          ${edge.srcId}::uuid, ${edge.dstId}::uuid,
          ${edge.srcNetwork}, ${edge.dstNetwork},
          ${familyOfLinkType(edge.linkType)}, ${edge.linkType},
          ${edge.relation}, ${edge.weight}, ${edge.validFrom}::timestamptz)`,
    ),
    sql`, `,
  );
  await db.execute(sql`
      INSERT INTO memory_links (
        bank_id, src_memory_id, dst_memory_id, src_network, dst_network,
        link_family, link_type, relation, weight, valid_from
      )
      VALUES ${tuples}
      ON CONFLICT (
        src_memory_id, dst_memory_id, link_type, COALESCE(relation, '')
      )
      DO UPDATE SET
        weight = EXCLUDED.weight,
        valid_from = EXCLUDED.valid_from,
        _updated_at = CURRENT_TIMESTAMP
    `);
  return chunk.length;
}

/** 库内跨三表参数化 kNN：单条 statement（避免平台身份注入下的多语句形态） */
export async function nearestNeighbors(
  db: PostgresJsDatabase,
  bankId: string,
  embedding: string,
): Promise<SemanticNeighbor[]> {
  const raw = await db.execute(sql`
    SELECT id, network, distance
    FROM (
      (
        SELECT id,
               'world_fact' AS network,
               embedding <=> ${embedding}::vector AS distance
        FROM world_facts
        WHERE bank_id = ${bankId} AND embedding IS NOT NULL
        ORDER BY embedding <=> ${embedding}::vector, id
        LIMIT ${NEIGHBOR_FETCH_LIMIT}
      )
      UNION ALL
      (
        SELECT id,
               'experience',
               embedding <=> ${embedding}::vector
        FROM experiences
        WHERE bank_id = ${bankId} AND embedding IS NOT NULL
        ORDER BY embedding <=> ${embedding}::vector, id
        LIMIT ${NEIGHBOR_FETCH_LIMIT}
      )
      UNION ALL
      (
        SELECT id,
               'observation',
               embedding <=> ${embedding}::vector
        FROM observations
        WHERE bank_id = ${bankId} AND embedding IS NOT NULL
        ORDER BY embedding <=> ${embedding}::vector, id
        LIMIT ${NEIGHBOR_FETCH_LIMIT}
      )
    ) AS candidates
    ORDER BY distance, id
    LIMIT ${NEIGHBOR_FETCH_LIMIT}
  `);
  const rows = raw as unknown as {
    id: string;
    network: string;
    distance: number;
  }[];
  return rows.map((row) => ({
    id: row.id,
    network: row.network,
    distance: Number(row.distance),
  }));
}

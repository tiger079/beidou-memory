/**
 * retain 写入路径的增量建边（v1.22.0）：
 * 修复链接层「快照式构造」缺陷——新记忆落库后即时补建 temporal/semantic 边，
 * 覆盖率不再随写入单调下降。
 * 开关：环境变量 LINK_INCREMENTAL_ON_RETAIN（默认 false）或
 * banks.link_incremental_on_retain（默认 false），任一开启即生效；
 * 失败只 warn 计数，绝不影响记忆写入（由调用方 try/catch 兜底）。
 * 语义阈值复用 link-build 实测并持久化的 banks.link_semantic_threshold。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { readBoolEnv } from '@server/common/utils/env';
import { banks, worldFacts } from '@server/database/schema';
import {
  BUSINESS_TIMEZONE,
  directedEdge,
  normalizeEdge,
  nearestNeighbors,
  temporalWeightOf,
  upsertMemoryLinks,
  type LinkEdgeInput,
  type NewMemoryRef,
  type SemanticNeighbor,
} from './link-edges.shared';

const NETWORK_TABLES: Record<NewMemoryRef['network'], string> = {
  world_fact: 'world_facts',
  experience: 'experiences',
  observation: 'observations',
};

const round4 = (value: number): number => Math.round(value * 10000) / 10000;

/** 存量因果回填单次扫描上限（小范围护栏，不做全库扫描） */
export const CAUSAL_BACKFILL_LIMIT = 500;

export interface IncrementalLinkConfig {
  enabled: boolean;
  /** null 表示该库从未跑过 link-build（无实测阈值，semantic 跳过） */
  semanticThreshold: number | null;
}

export interface IncrementalLinkResult {
  temporalEdges: number;
  semanticEdges: number;
  /** v1.23.0 因果边（caused_by 有向，src=结果 dst=原因） */
  causalEdges: number;
  skippedNoEmbedding: number;
  skippedNoThreshold: number;
  /** 降级占位符行（skipSemantic）：向量不代表真实语义，不建语义边 */
  skippedPlaceholder: number;
}

@Injectable()
export class LinkIncrementalService {
  private readonly logger = new Logger(LinkIncrementalService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 开关与阈值解析：一次主键单行 SELECT；环境变量开 = 不再依赖库开关 */
  async resolveConfig(bankId: string): Promise<IncrementalLinkConfig> {
    const envOn = readBoolEnv('LINK_INCREMENTAL_ON_RETAIN', false);
    const rows = await this.db
      .select({
        flag: banks.linkIncrementalOnRetain,
        threshold: banks.linkSemanticThreshold,
      })
      .from(banks)
      .where(eq(banks.id, bankId))
      .limit(1);
    const flag: boolean = rows[0]?.flag === true;
    return {
      enabled: envOn || flag,
      semanticThreshold: rows[0]?.threshold ?? null,
    };
  }

  /**
   * 为本批次新增记忆补建 temporal / semantic / caused_by 边。
   * entity 族仍由离线 link-build 构造（依赖 relations 全量打标记忆）。
   */
  async buildForNewMemories(
    bankId: string,
    refs: NewMemoryRef[],
    config: IncrementalLinkConfig,
  ): Promise<IncrementalLinkResult> {
    const result: IncrementalLinkResult = {
      temporalEdges: 0,
      semanticEdges: 0,
      causalEdges: 0,
      skippedNoEmbedding: 0,
      skippedNoThreshold: 0,
      skippedPlaceholder: 0,
    };
    if (refs.length === 0) return result;

    const temporalEdges: LinkEdgeInput[] = [];
    for (const ref of refs) {
      if (ref.occurredAt === null) continue;
      try {
        for (const neighbor of await this.temporalNeighbors(bankId, ref)) {
          const validFrom: string | null =
            ref.occurredAt !== null && ref.occurredAt > neighbor.occurredAt
              ? ref.occurredAt
              : neighbor.occurredAt;
          temporalEdges.push(
            normalizeEdge(
              ref,
              { id: neighbor.id, network: ref.network },
              'temporal',
              null,
              temporalWeightOf(ref.occurredAt, neighbor.occurredAt),
              validFrom,
            ),
          );
        }
      } catch (error) {
        this.logger.warn(
          `增量建边：temporal 邻居查询失败（库 ${bankId}，记忆 ${ref.id}）：${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    result.temporalEdges = await upsertMemoryLinks(
      this.db,
      bankId,
      temporalEdges,
    );

    if (config.semanticThreshold === null) {
      result.skippedNoThreshold = refs.length;
      return result;
    }
    const semanticEdges: LinkEdgeInput[] = [];
    for (const ref of refs) {
      if (ref.skipSemantic === true) {
        result.skippedPlaceholder += 1;
        continue;
      }
      try {
        const embedding = await this.embeddingOf(ref);
        if (embedding === null) {
          result.skippedNoEmbedding += 1;
          continue;
        }
        const neighbors = await nearestNeighbors(
          this.db,
          bankId,
          embedding,
        );
        const picked = neighbors
          .filter((item: SemanticNeighbor) => item.id !== ref.id)
          .slice(0, 2)
          .filter(
            (item: SemanticNeighbor) =>
              item.distance < (config.semanticThreshold ?? 0),
          );
        for (const item of picked) {
          semanticEdges.push(
            normalizeEdge(
              ref,
              { id: item.id, network: item.network },
              'semantic',
              null,
              round4(Math.max(0, 1 - item.distance)),
              null,
            ),
          );
        }
      } catch (error) {
        this.logger.warn(
          `增量建边：semantic 构造失败（库 ${bankId}，记忆 ${ref.id}）：${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    result.semanticEdges = await upsertMemoryLinks(
      this.db,
      bankId,
      semanticEdges,
    );
    return result;
  }

  /**
   * v1.23.0 caused_by 边（不受增量开关门控）：新事实带 causedBy 时，
   * 先在本批内容内匹配原因事实（归一化相等/包含），未命中再查同库
   * world_facts 精确内容匹配（limit 5，跨 bank 不可见）；
   * 命中即产有向边 src=结果记忆 dst=原因记忆（单向存，不双写），
   * 未命中仅存描述不建边；重复写入由唯一索引幂等挡重。
   */
  async buildCausalEdges(
    bankId: string,
    refs: NewMemoryRef[],
  ): Promise<number> {
    const factRefs = refs.filter(
      (ref: NewMemoryRef) =>
        ref.network === 'world_fact' &&
        Array.isArray(ref.causedBy) &&
        ref.causedBy.length > 0,
    );
    if (factRefs.length === 0) return 0;
    const contentById = new Map<string, string>();
    const batchRows = await this.db
      .select({ id: worldFacts.id, content: worldFacts.content })
      .from(worldFacts)
      .where(
        and(
          eq(worldFacts.bankId, bankId),
          inArray(
            worldFacts.id,
            factRefs.map((ref: NewMemoryRef) => ref.id),
          ),
        ),
      );
    for (const row of batchRows) contentById.set(row.id, row.content);
    const normalize = (text: string): string =>
      text.trim().toLowerCase().replace(/\s+/gu, '');
    const batchByNorm = new Map<string, string>();
    for (const [id, content] of contentById) {
      batchByNorm.set(normalize(content), id);
    }

    const edges: LinkEdgeInput[] = [];
    for (const ref of factRefs) {
      const effectContent = contentById.get(ref.id) ?? '';
      const effectNorm = normalize(effectContent);
      for (const cause of ref.causedBy ?? []) {
        const causeNorm = normalize(cause);
        if (causeNorm.length === 0) continue;
        try {
          // 本批匹配：归一化相等，或原因描述与事实正文互相包含
          let causeId: string | null = batchByNorm.get(causeNorm) ?? null;
          if (causeId === null) {
            for (const [id, content] of contentById) {
              if (id === ref.id) continue;
              const norm = normalize(content);
              if (norm.includes(causeNorm) || causeNorm.includes(norm)) {
                causeId = id;
                break;
              }
            }
          }
          // 同库精确内容匹配兑底（不模糊匹配，避免错接因果）
          if (causeId === null) {
            const rows = await this.db
              .select({ id: worldFacts.id })
              .from(worldFacts)
              .where(
                and(
                  eq(worldFacts.bankId, bankId),
                  eq(worldFacts.content, cause),
                ),
              )
              .limit(5);
            causeId = rows[0]?.id ?? null;
          }
          if (causeId === null || causeId === ref.id) continue;
          if (effectNorm === normalize(contentById.get(causeId) ?? '')) continue;
          edges.push(
            directedEdge(
              { id: ref.id, network: 'world_fact' },
              { id: causeId, network: 'world_fact' },
              'caused_by',
              cause,
              1.0,
              ref.occurredAt,
            ),
          );
        } catch (error) {
          this.logger.warn(
            `增量建边：caused_by 匹配失败（库 ${bankId}，记忆 ${ref.id}）：${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }
    return upsertMemoryLinks(this.db, bankId, edges);
  }

  /**
   * v1.23.0 存量回填：扫目标库 caused_by <> '[]' 的 world_facts，
   * 只在本 bank 内解析原因事实（uuid 直引或内容匹配），
   * 解析不到的 id/描述跳过并计数；幂等（唯一索引挡重）。
   * 小范围入口：bankId 必传，单次扫描上限 CAUSAL_BACKFILL_LIMIT。
   */
  async backfillCausalForBank(bankId: string): Promise<{
    scanned: number;
    edges: number;
    skipped: number;
  }> {
    const rows = await this.db
      .select({
        id: worldFacts.id,
        causedBy: worldFacts.causedBy,
        occurredAt: worldFacts.occurredAt,
      })
      .from(worldFacts)
      .where(
        and(
          eq(worldFacts.bankId, bankId),
          sql`caused_by <> '[]'::jsonb`,
        ),
      )
      .orderBy(worldFacts.id)
      .limit(CAUSAL_BACKFILL_LIMIT);
    if (rows.length === 0) return { scanned: 0, edges: 0, skipped: 0 };

    const refs: NewMemoryRef[] = rows.map(
      (row: (typeof rows)[number]): NewMemoryRef => ({
        id: row.id,
        network: 'world_fact',
        occurredAt:
          row.occurredAt === null ? null : row.occurredAt.toISOString(),
        causedBy: Array.isArray(row.causedBy)
          ? (row.causedBy as unknown[]).filter(
              (item: unknown): item is string => typeof item === 'string',
            )
          : [],
      }),
    );
    const totalDescriptions: number = refs.reduce(
      (sum: number, ref: NewMemoryRef) => sum + (ref.causedBy?.length ?? 0),
      0,
    );
    const edges: number = await this.buildCausalEdges(bankId, refs);
    return {
      scanned: rows.length,
      edges,
      skipped: totalDescriptions - edges,
    };
  }

  /** 同业务日（业务时区）内按 (occurred_at, id) 序的前驱与后继各一条 */
  private async temporalNeighbors(
    bankId: string,
    ref: NewMemoryRef,
  ): Promise<{ id: string; occurredAt: string }[]> {
    const tableName = NETWORK_TABLES[ref.network];
    const dayExpr = (direction: '<' | '>') => sql`
          (
            SELECT id, occurred_at::text AS "occurredAt"
            FROM ${sql.raw(tableName)}
            WHERE bank_id = ${bankId}
              AND occurred_at IS NOT NULL
              AND date_trunc(
                    'day', occurred_at AT TIME ZONE ${BUSINESS_TIMEZONE}::text
                  ) = date_trunc(
                    'day', ${ref.occurredAt}::timestamptz
                      AT TIME ZONE ${BUSINESS_TIMEZONE}::text
                  )
              AND (occurred_at, id) ${sql.raw(direction)} (
                    ${ref.occurredAt}::timestamptz, ${ref.id}::uuid
                  )
            ORDER BY occurred_at ${direction === '<' ? sql.raw('DESC') : sql.raw('ASC')},
                     id ${direction === '<' ? sql.raw('DESC') : sql.raw('ASC')}
            LIMIT 1
          )`;
    const raw = await this.db.execute(sql`
      SELECT id, "occurredAt" FROM (
        ${dayExpr('<')}
        UNION ALL
        ${dayExpr('>')}
      ) neighbors
    `);
    return raw as unknown as { id: string; occurredAt: string }[];
  }

  private async embeddingOf(ref: NewMemoryRef): Promise<string | null> {
    const tableName = NETWORK_TABLES[ref.network];
    const raw = await this.db.execute(sql`
      SELECT embedding::text AS embedding
      FROM ${sql.raw(tableName)}
      WHERE id = ${ref.id}::uuid
      LIMIT 1
    `);
    const rows = raw as unknown as { embedding: string | null }[];
    const value = rows[0]?.embedding ?? null;
    return value === null ? null : value;
  }
}

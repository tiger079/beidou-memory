import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  entities,
  entityMergeDecisions,
  experiences,
  observations,
  relations,
  skillCards,
  worldFacts,
} from '@server/database/schema';
import {
  canClusterNewNames,
  canMergeIntoExisting,
  normalizeName,
  stripDecorative,
} from '@server/modules/memory/entity-similarity';
import { clusterNamesBy } from '@server/modules/memory/entity-cluster.shared';
import { tierOf } from '@server/modules/memory/entity-merge-tier';
import {
  isPgUniqueViolation,
  pgConstraintOf,
} from '@server/common/utils/pg-errors';
import { isEntityMergeDecisionStatus } from '@shared/api.interface';
import type {
  EntityMergeCluster,
  EntityMergeDecisionItem,
  EntityMergeDecisionListResult,
  EntityMergeDecisionStatus,
  EntityMergeMemberEvidence,
  EntityMergePreviewCluster,
  EntityMergePreviewResult,
  EntityMergeRestoreResult,
  EntityMergeResult,
  EntityMergeTier,
} from '@shared/api.interface';
import { toIso, toIsoOrNull, toStrArr } from './serialize.util';
import { EntitiesService } from './entities.service';
import {
  decisionKeyOf,
  loadMemberRelations,
  loadMemberSamples,
  loadMemoryPreimage,
  loadMergeImpact,
  parseMergeResult,
  parsePreimage,
  toDateOrNull,
  type EntityMergePreimage,
  type EntityRow,
  type PreimageMemory,
} from './entity-merge-evidence';

type Tx = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0];
type DecisionRow = typeof entityMergeDecisions.$inferSelect;

interface RelationRow {
  id: string;
  src: string;
  dst: string;
  relation: string;
  relationType: string | null;
  linkFamily: string | null;
  validFrom: Date | null;
}

interface RelationRewriteDraft {
  id: string;
  src: string;
  dst: string;
  nextSrc: string;
  nextDst: string;
}

const TIER_RANK: Record<EntityMergeTier, number> = {
  caution: 0,
  decorative: 1,
  writing: 2,
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 廉价预筛：normalize 名相等或装饰核心相等才值得跑完整判定（与双门同构） */
function maybeSimilar(
  a: { norm: string; core: string },
  b: { norm: string; core: string },
): boolean {
  if (a.norm === b.norm) return true;
  return a.core.length > 0 && a.core === b.core;
}

/** 排序：caution 优先（风险多的更前），同档按受影响行数降序 */
function compareClusters(
  a: EntityMergePreviewCluster,
  b: EntityMergePreviewCluster,
): number {
  const rank = TIER_RANK[a.tier] - TIER_RANK[b.tier];
  if (rank !== 0) return rank;
  if (b.risks.length !== a.risks.length) return b.risks.length - a.risks.length;
  return b.affectedRows - a.affectedRows;
}

@Injectable()
export class EntityMergeService {
  private readonly logger = new Logger(EntityMergeService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly entitiesService: EntitiesService,
  ) {}

  /** 技能卡名集合（lower）：卡名实体不参与合并，保证技能保底入图与卡名边不悬空 */
  private async skillCardNameSet(bankId: string): Promise<Set<string>> {
    const rows = await this.db
      .select({ name: skillCards.name })
      .from(skillCards)
      .where(eq(skillCards.bankId, bankId));
    return new Set(
      rows.map((r: { name: string }) => r.name.trim().toLowerCase()),
    );
  }

  /** 已留痕的裁决簇键集合（preview 据此剔除已否决簇） */
  private async decisionKeySet(
    bankId: string,
    status: EntityMergeDecisionStatus,
  ): Promise<Set<string>> {
    const rows = await this.db
      .select({ clusterKey: entityMergeDecisions.clusterKey })
      .from(entityMergeDecisions)
      .where(
        and(
          eq(entityMergeDecisions.bankId, bankId),
          eq(entityMergeDecisions.status, status),
        ),
      );
    return new Set(rows.map((r: { clusterKey: string }) => r.clusterKey));
  }

  /** 只读预筛：全库实体 union-find 聚类出候选簇，供人工确认 */
  async preview(bankId: string): Promise<EntityMergePreviewResult> {
    const cardNames: Set<string> = await this.skillCardNameSet(bankId);
    const isCardName = (name: string): boolean =>
      cardNames.has(name.trim().toLowerCase());
    const allRows: EntityRow[] = await this.db
      .select()
      .from(entities)
      .where(eq(entities.bankId, bankId));
    const rows: EntityRow[] = allRows.filter(
      (r: EntityRow) => !isCardName(r.name),
    );
    const exemptSkillNames = allRows.length - rows.length;
    if (exemptSkillNames > 0) {
      this.logger.log(
        `实体合并预览：${exemptSkillNames} 个技能卡名实体已豁免出簇`,
      );
    }
    const pre = rows.map((r: EntityRow) => {
      const norm = normalizeName(r.name);
      return { norm, core: stripDecorative(r.name) };
    });
    const preByName = new Map<string, { norm: string; core: string }>(
      rows.map((r: EntityRow, i: number) => [r.name, pre[i]]),
    );
    const canonicalByName = clusterNamesBy(
      rows.map((r: EntityRow) => r.name),
      (a: string, b: string): boolean => {
        const pa = preByName.get(a);
        const pb = preByName.get(b);
        if (pa === undefined || pb === undefined) return false;
        if (!maybeSimilar(pa, pb)) return false;
        return canClusterNewNames(a, b) || canMergeIntoExisting(a, b);
      },
    );
    const groups = new Map<string, string[]>();
    for (const row of rows) {
      const root = canonicalByName.get(row.name) ?? row.name;
      if (root === row.name) continue;
      const list = groups.get(root) ?? [];
      list.push(row.name);
      groups.set(root, list);
    }
    const clusterNames = [...groups.keys()];
    const affected = await this.countAffected(bankId, clusterNames, cardNames);
    const dismissedKeys: Set<string> = await this.decisionKeySet(
      bankId,
      'dismissed',
    );
    const clusters: EntityMergePreviewCluster[] = [];
    let dismissedCount = 0;
    for (const canonical of clusterNames) {
      const variants: string[] = groups.get(canonical) ?? [];
      if (dismissedKeys.has(decisionKeyOf(canonical, variants))) {
        dismissedCount += 1;
        continue;
      }
      const affectedRows: number = affected.get(canonical) ?? 0;
      const tiered: {
        tier: EntityMergeTier;
        risks: EntityMergePreviewCluster['risks'];
      } = tierOf(canonical, variants, affectedRows);
      clusters.push({
        canonical,
        variants,
        affectedRows,
        tier: tiered.tier,
        risks: tiered.risks,
      });
    }
    clusters.sort(compareClusters);
    return { clusters, dismissedCount, exemptSkillNames };
  }

  /** 单簇完整证据（成员引用原文/关系边/引用次数）与确定性影响预估 */
  async clusterDetail(
    bankId: string,
    canonical: string,
    variants: string[],
  ): Promise<EntityMergePreviewCluster> {
    if (canonical.trim().length === 0) {
      throw new BadRequestException('规范名不能为空');
    }
    const cardNames: Set<string> = await this.skillCardNameSet(bankId);
    const isCardName = (name: string): boolean =>
      cardNames.has(name.trim().toLowerCase());
    const memberNames: string[] = [...new Set([canonical, ...variants])];
    const probeNames: string[] = memberNames;
    const effectiveVariants: string[] = variants.filter(
      (v: string) => !isCardName(v),
    );
    const entityRows: EntityRow[] = await this.db
      .select()
      .from(entities)
      .where(
        and(
          eq(entities.bankId, bankId),
          inArray(entities.name, probeNames),
        ),
      );
    const rowByName = new Map<string, EntityRow>(
      entityRows.map((row: EntityRow) => [row.name, row]),
    );
    const [refCounts, samplesByName, relationsByName, affected] =
      await Promise.all([
        this.entitiesService.buildRefCountMap(bankId, probeNames),
        loadMemberSamples(this.db, bankId, probeNames),
        loadMemberRelations(this.db, bankId, probeNames),
        this.countAffected(bankId, [canonical], cardNames),
      ]);
    const members: EntityMergeMemberEvidence[] = memberNames
      .filter((name: string) => rowByName.has(name))
      .map((name: string) => {
        const row = rowByName.get(name);
        return {
          name,
          refCount: refCounts.get(name) ?? 0,
          aliases: row === undefined ? [] : toStrArr(row.aliases),
          createdAt: row === undefined ? '' : toIso(row.createdAt),
          samples: samplesByName.get(name) ?? [],
          relations: relationsByName.get(name) ?? [],
        };
      });
    const affectedRows: number = affected.get(canonical) ?? 0;
    const tiered: {
      tier: EntityMergeTier;
      risks: EntityMergePreviewCluster['risks'];
    } = tierOf(canonical, variants, affectedRows);
    const variantRows: EntityRow[] = effectiveVariants
      .map((name: string) => rowByName.get(name))
      .filter(
        (row: EntityRow | undefined): row is EntityRow => row !== undefined,
      );
    const impact = await loadMergeImpact(this.db, bankId, {
      canonical,
      variants: effectiveVariants,
      canonicalRow: rowByName.get(canonical),
      variantRows,
      cardNames,
    });
    return {
      canonical,
      variants,
      affectedRows,
      tier: tiered.tier,
      risks: tiered.risks,
      members,
      impact,
    };
  }

  /** 否决一簇：留痕后 preview 不再出现（幂等按 clusterKey upsert） */
  async dismiss(
    bankId: string,
    canonical: string,
    variants: string[],
    reason?: string,
    userId?: string,
  ): Promise<EntityMergeDecisionItem> {
    if (canonical.trim().length === 0) {
      throw new BadRequestException('规范名不能为空');
    }
    if (variants.length === 0) {
      throw new BadRequestException('变体列表不能为空');
    }
    if (variants.includes(canonical)) {
      throw new BadRequestException('变体列表不能包含规范名自身');
    }
    const clusterKey = decisionKeyOf(canonical, variants);
    const payload = {
      canonical,
      variants,
      status: 'dismissed',
      reason: reason ?? null,
      resolvedBy: userId ?? null,
      resolvedAt: new Date(),
    };
    try {
      const rows: DecisionRow[] = await this.db
        .insert(entityMergeDecisions)
        .values({ bankId, clusterKey, ...payload })
        .onConflictDoUpdate({
          target: [
            entityMergeDecisions.bankId,
            entityMergeDecisions.clusterKey,
          ],
          set: payload,
        })
        .returning();
      if (rows.length === 0) {
        throw new ConflictException('裁决写入失败，请重试');
      }
      return this.toDecisionItem(rows[0]);
    } catch (error) {
      if (!isPgUniqueViolation(error)) throw error;
      this.logger.warn(
        `裁决写入撞唯一索引，回读既有行 ${pgConstraintOf(error)}`,
      );
      const rows: DecisionRow[] = await this.db
        .select()
        .from(entityMergeDecisions)
        .where(
          and(
            eq(entityMergeDecisions.bankId, bankId),
            eq(entityMergeDecisions.clusterKey, clusterKey),
          ),
        )
        .limit(1);
      if (rows.length === 0) {
        throw new ConflictException('裁决写入冲突，请重试');
      }
      return this.toDecisionItem(rows[0]);
    }
  }

  /** 裁决留痕分页：按 resolvedAt 降序（空值排后） */
  async listDecisions(
    bankId: string,
    status: EntityMergeDecisionStatus | undefined,
    page: number,
    pageSize: number,
  ): Promise<EntityMergeDecisionListResult> {
    const currentPage = page > 0 ? Math.trunc(page) : 1;
    const size = pageSize > 0 ? Math.min(Math.trunc(pageSize), 100) : 20;
    const where =
      status === undefined
        ? eq(entityMergeDecisions.bankId, bankId)
        : and(
            eq(entityMergeDecisions.bankId, bankId),
            eq(entityMergeDecisions.status, status),
          );
    const [countRows, rows] = await Promise.all([
      this.db
        .select({ value: sql<number>`count(*)::int` })
        .from(entityMergeDecisions)
        .where(where),
      this.db
        .select()
        .from(entityMergeDecisions)
        .where(where)
        .orderBy(
          sql`${entityMergeDecisions.resolvedAt} desc nulls last`,
          desc(entityMergeDecisions.id),
        )
        .limit(size)
        .offset((currentPage - 1) * size),
    ]);
    return {
      items: rows.map((row: DecisionRow) => this.toDecisionItem(row)),
      total: countRows[0]?.value ?? 0,
      page: currentPage,
      pageSize: size,
    };
  }

  /** 按前像还原一次合并（仅 merged 且前像完整） */
  async restore(
    bankId: string,
    decisionId: string,
  ): Promise<EntityMergeRestoreResult> {
    if (!UUID_RE.test(decisionId)) {
      throw new NotFoundException('裁决记录不存在');
    }
    const rows: DecisionRow[] = await this.db
      .select()
      .from(entityMergeDecisions)
      .where(
        and(
          eq(entityMergeDecisions.id, decisionId),
          eq(entityMergeDecisions.bankId, bankId),
        ),
      )
      .limit(1);
    if (rows.length === 0) {
      throw new NotFoundException('裁决记录不存在');
    }
    const decision: DecisionRow = rows[0];
    if (decision.status === 'restored') {
      throw new ConflictException('该裁决已还原，不能重复还原');
    }
    if (decision.status !== 'merged') {
      throw new BadRequestException('只有已合并的裁决可以还原');
    }
    if (!decision.preimageComplete) {
      throw new BadRequestException('前像不完整（记忆前像已截断），无法还原');
    }
    const preimage = parsePreimage(decision.preimage);
    if (preimage === null) {
      throw new BadRequestException('前像缺失，无法还原');
    }
    return this.db.transaction(async (tx: Tx) => {
      let entitiesRestored = 0;
      for (const item of preimage.entities) {
        if (item.name.length === 0) continue;
        const inserted = await tx
          .insert(entities)
          .values({ bankId, name: item.name, aliases: item.aliases })
          .onConflictDoNothing()
          .returning({ id: entities.id });
        entitiesRestored += inserted.length;
      }
      const canonicalAliasesRolledBack = await tx
        .update(entities)
        .set({ aliases: preimage.canonicalAliases })
        .where(
          and(
            eq(entities.bankId, bankId),
            eq(entities.name, decision.canonical),
          ),
        )
        .returning({ id: entities.id });
      entitiesRestored += canonicalAliasesRolledBack.length;
      let relationsRestored = 0;
      for (const item of preimage.relationsRewritten) {
        if (item.id.length === 0) continue;
        const updated = await tx
          .update(relations)
          .set({ src: item.src, dst: item.dst })
          .where(
            and(
              eq(relations.id, item.id),
              eq(relations.bankId, bankId),
            ),
          )
          .returning({ id: relations.id });
        relationsRestored += updated.length;
      }
      for (const item of preimage.relationsDeleted) {
        if (item.relation.length === 0) continue;
        const inserted = await tx
          .insert(relations)
          .values({
            bankId,
            src: item.src,
            dst: item.dst,
            relation: item.relation,
            relationType: item.relationType,
            linkFamily: item.linkFamily,
            validFrom: toDateOrNull(item.validFrom),
          })
          .returning({ id: relations.id });
        relationsRestored += inserted.length;
      }
      let memoriesRestored = 0;
      const factRows: PreimageMemory[] = preimage.memories.filter(
        (item: PreimageMemory) => item.network === 'world_facts',
      );
      for (const item of factRows) {
        const updated = await tx
          .update(worldFacts)
          .set({ entities: item.entities })
          .where(
            and(
              eq(worldFacts.id, item.id),
              eq(worldFacts.bankId, bankId),
            ),
          )
          .returning({ id: worldFacts.id });
        memoriesRestored += updated.length;
      }
      const expRows: PreimageMemory[] = preimage.memories.filter(
        (item: PreimageMemory) => item.network === 'experiences',
      );
      for (const item of expRows) {
        const updated = await tx
          .update(experiences)
          .set({ entities: item.entities })
          .where(
            and(
              eq(experiences.id, item.id),
              eq(experiences.bankId, bankId),
            ),
          )
          .returning({ id: experiences.id });
        memoriesRestored += updated.length;
      }
      const obsRows: PreimageMemory[] = preimage.memories.filter(
        (item: PreimageMemory) => item.network === 'observations',
      );
      for (const item of obsRows) {
        const updated = await tx
          .update(observations)
          .set({ entities: item.entities })
          .where(
            and(
              eq(observations.id, item.id),
              eq(observations.bankId, bankId),
            ),
          )
          .returning({ id: observations.id });
        memoriesRestored += updated.length;
      }
      const touched = await tx
        .update(entityMergeDecisions)
        .set({ status: 'restored' })
        .where(
          and(
            eq(entityMergeDecisions.id, decisionId),
            eq(entityMergeDecisions.bankId, bankId),
          ),
        )
        .returning({ id: entityMergeDecisions.id });
      if (touched.length === 0) {
        throw new NotFoundException('裁决记录不存在');
      }
      this.logger.log(
        `entity merge restore bank=${bankId} decision=${decisionId} ` +
          `entities=${entitiesRestored} relations=${relationsRestored} ` +
          `memories=${memoriesRestored}`,
      );
      return { entitiesRestored, relationsRestored, memoriesRestored };
    });
  }

  /** 幂等物理合并：变体入 canonical.aliases、删变体行、改写全部引用 */
  async merge(
    bankId: string,
    clusters: EntityMergeCluster[],
    reason?: string,
    userId?: string,
  ): Promise<EntityMergeResult> {
    if (clusters.length === 0) {
      throw new BadRequestException('合并簇不能为空');
    }
    for (const cluster of clusters) {
      if (cluster.canonical.trim().length === 0) {
        throw new BadRequestException('规范名不能为空');
      }
      if (cluster.variants.includes(cluster.canonical)) {
        throw new BadRequestException('变体列表不能包含规范名自身');
      }
    }
    const result: EntityMergeResult = {
      entitiesMerged: 0,
      relationsRewritten: 0,
      relationsDeduped: 0,
      memoriesRetagged: 0,
    };
    const cardNames: Set<string> = await this.skillCardNameSet(bankId);
    const isCardName = (name: string): boolean =>
      cardNames.has(name.trim().toLowerCase());
    await this.db.transaction(async (tx: Tx) => {
      for (const cluster of clusters) {
        if (isCardName(cluster.canonical)) {
          this.logger.warn(
            `跳过合并：规范名 ${cluster.canonical} 是技能卡名实体（已豁免）`,
          );
          continue;
        }
        const variants: string[] = cluster.variants.filter(
          (v: string) => !isCardName(v),
        );
        if (variants.length === 0) continue;
        const nameMap = new Map<string, string>(
          variants.map((v: string) => [v, cluster.canonical]),
        );
        const canonicalRows = await tx
          .select()
          .from(entities)
          .where(
            and(
              eq(entities.bankId, bankId),
              eq(entities.name, cluster.canonical),
            ),
          );
        if (canonicalRows.length === 0) continue;
        const canonicalRow: EntityRow = canonicalRows[0];
        const variantRows: EntityRow[] = await tx
          .select()
          .from(entities)
          .where(
            and(
              eq(entities.bankId, bankId),
              inArray(entities.name, variants),
            ),
          );
        if (variantRows.length === 0) continue;

        const mergedAliases = new Set<string>(toStrArr(canonicalRow.aliases));
        for (const row of variantRows) {
          mergedAliases.add(row.name);
          for (const alias of toStrArr(row.aliases)) {
            if (alias !== cluster.canonical) mergedAliases.add(alias);
          }
        }
        mergedAliases.delete(cluster.canonical);
        for (const alias of [...mergedAliases]) {
          if (isCardName(alias)) mergedAliases.delete(alias);
        }

        const relRows: RelationRow[] = await tx
          .select({
            id: relations.id,
            src: relations.src,
            dst: relations.dst,
            relation: relations.relation,
            relationType: relations.relationType,
            linkFamily: relations.linkFamily,
            validFrom: relations.validFrom,
          })
          .from(relations)
          .where(
            and(
              eq(relations.bankId, bankId),
              or(
                inArray(relations.src, variants),
                inArray(relations.dst, variants),
              ),
            ),
          );
        const rewriteDrafts: RelationRewriteDraft[] = [];
        const dedupRows: RelationRow[] = [];
        if (relRows.length > 0) {
          const relRowIds = new Set<string>(
            relRows.map((r: RelationRow) => r.id),
          );
          const allRels = await tx
            .select({
              id: relations.id,
              src: relations.src,
              dst: relations.dst,
              relation: relations.relation,
            })
            .from(relations)
            .where(eq(relations.bankId, bankId));
          const seenKeys = new Set<string>(
            allRels
              .filter((r: { id: string }) => !relRowIds.has(r.id))
              .map(
                (r: { src: string; dst: string; relation: string }) =>
                  `${r.src}|${r.dst}|${r.relation}`,
              ),
          );
          for (const row of relRows) {
            const nextSrc = nameMap.get(row.src) ?? row.src;
            const nextDst = nameMap.get(row.dst) ?? row.dst;
            if (nextSrc === nextDst) {
              dedupRows.push(row);
              continue;
            }
            const key = `${nextSrc}|${nextDst}|${row.relation}`;
            if (seenKeys.has(key)) {
              dedupRows.push(row);
              continue;
            }
            seenKeys.add(key);
            rewriteDrafts.push({
              id: row.id,
              src: row.src,
              dst: row.dst,
              nextSrc,
              nextDst,
            });
          }
        }

        const memoryPreimage = await loadMemoryPreimage(tx, bankId, variants);
        const preimage: EntityMergePreimage = {
          canonicalAliases: toStrArr(canonicalRow.aliases),
          entities: variantRows.map((row: EntityRow) => ({
            name: row.name,
            aliases: toStrArr(row.aliases),
          })),
          relationsRewritten: rewriteDrafts.map(
            (draft: RelationRewriteDraft) => ({
              id: draft.id,
              src: draft.src,
              dst: draft.dst,
            }),
          ),
          relationsDeleted: dedupRows.map((row: RelationRow) => ({
            src: row.src,
            dst: row.dst,
            relation: row.relation,
            relationType: row.relationType,
            linkFamily: row.linkFamily,
            weight: null,
            validFrom: toIsoOrNull(row.validFrom),
          })),
          memories: memoryPreimage.memories,
        };

        await tx
          .update(entities)
          .set({ aliases: [...mergedAliases] })
          .where(eq(entities.id, canonicalRow.id));
        const deleted = await tx
          .delete(entities)
          .where(
            and(
              eq(entities.bankId, bankId),
              inArray(
                entities.id,
                variantRows.map((r: EntityRow) => r.id),
              ),
            ),
          )
          .returning({ id: entities.id });
        for (const draft of rewriteDrafts) {
          await tx
            .update(relations)
            .set({ src: draft.nextSrc, dst: draft.nextDst })
            .where(eq(relations.id, draft.id))
            .returning({ id: relations.id });
        }
        if (dedupRows.length > 0) {
          await tx
            .delete(relations)
            .where(
              inArray(
                relations.id,
                dedupRows.map((row: RelationRow) => row.id),
              ),
            )
            .returning({ id: relations.id });
        }

        const clusterResult: EntityMergeResult = {
          entitiesMerged: deleted.length,
          relationsRewritten: rewriteDrafts.length,
          relationsDeduped: dedupRows.length,
          memoriesRetagged: 0,
        };
        clusterResult.memoriesRetagged += await this.retagNetwork(
          tx,
          worldFacts,
          bankId,
          nameMap,
        );
        clusterResult.memoriesRetagged += await this.retagNetwork(
          tx,
          experiences,
          bankId,
          nameMap,
        );
        clusterResult.memoriesRetagged += await this.retagNetwork(
          tx,
          observations,
          bankId,
          nameMap,
        );

        result.entitiesMerged += clusterResult.entitiesMerged;
        result.relationsRewritten += clusterResult.relationsRewritten;
        result.relationsDeduped += clusterResult.relationsDeduped;
        result.memoriesRetagged += clusterResult.memoriesRetagged;

        const decisionPayload = {
          canonical: cluster.canonical,
          variants,
          status: 'merged',
          reason: reason ?? null,
          preimage,
          preimageComplete: memoryPreimage.complete,
          result: clusterResult,
          resolvedBy: userId ?? null,
          resolvedAt: new Date(),
        };
        const clusterKey = decisionKeyOf(cluster.canonical, variants);
        await tx
          .insert(entityMergeDecisions)
          .values({ bankId, clusterKey, ...decisionPayload })
          .onConflictDoUpdate({
            target: [
              entityMergeDecisions.bankId,
              entityMergeDecisions.clusterKey,
            ],
            set: decisionPayload,
          })
          .returning({ id: entityMergeDecisions.id });
        if (!memoryPreimage.complete) {
          this.logger.warn(
            `合并前像截断：bank=${bankId} cluster=${cluster.canonical} ` +
              'memories 超 2000 行，本簇不可还原',
          );
        }
      }
    });
    this.logger.log(
      `entity merge bank=${bankId} ` + JSON.stringify(result),
    );
    return result;
  }

  private toDecisionItem(row: DecisionRow): EntityMergeDecisionItem {
    const status: EntityMergeDecisionStatus = isEntityMergeDecisionStatus(
      row.status,
    )
      ? row.status
      : 'dismissed';
    const preimage = parsePreimage(row.preimage);
    return {
      id: row.id,
      canonical: row.canonical,
      variants: toStrArr(row.variants),
      status,
      reason: row.reason,
      resolvedBy: row.resolvedBy,
      resolvedAt: toIsoOrNull(row.resolvedAt),
      result: parseMergeResult(row.result),
      preimageComplete: row.preimageComplete,
      canRestore: status === 'merged' && row.preimageComplete && preimage !== null,
    };
  }

  private async countAffected(
    bankId: string,
    canonicals: string[],
    cardNames: Set<string>,
  ): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (canonicals.length === 0) return out;
    const rows: EntityRow[] = await this.db
      .select()
      .from(entities)
      .where(eq(entities.bankId, bankId));
    const parent = new Map<string, string>();
    for (const canonical of canonicals) parent.set(canonical, canonical);
    for (const row of rows) {
      if (cardNames.has(row.name.trim().toLowerCase())) continue;
      for (const canonical of canonicals) {
        if (row.name === canonical) continue;
        if (canMergeIntoExisting(canonical, row.name)) {
          parent.set(row.name, canonical);
        }
      }
    }
    const variantNames = [...parent.keys()].filter(
      (n: string) => parent.get(n) !== n,
    );
    if (variantNames.length === 0) return out;
    const [relRows, wfRows, expRows, obsRows] = await Promise.all([
      this.db
        .select({ src: relations.src, dst: relations.dst })
        .from(relations)
        .where(
          and(
            eq(relations.bankId, bankId),
            or(
              inArray(relations.src, variantNames),
              inArray(relations.dst, variantNames),
            ),
          ),
        ),
      this.loadTagged(worldFacts, bankId, variantNames),
      this.loadTagged(experiences, bankId, variantNames),
      this.loadTagged(observations, bankId, variantNames),
    ]);
    const bump = (name: string): void => {
      const canonical = parent.get(name);
      if (canonical === undefined || canonical === name) return;
      out.set(canonical, (out.get(canonical) ?? 0) + 1);
    };
    for (const r of relRows) {
      bump(r.src);
      bump(r.dst);
    }
    for (const rowsOfNetwork of [wfRows, expRows, obsRows]) {
      for (const row of rowsOfNetwork) {
        for (const name of row.names) bump(name);
      }
    }
    return out;
  }

  private async loadTagged(
    table: typeof worldFacts | typeof experiences | typeof observations,
    bankId: string,
    variantNames: string[],
  ): Promise<{ names: string[] }[]> {
    const rows = await this.db
      .select({ entities: table.entities })
      .from(table)
      .where(eq(table.bankId, bankId));
    const variantSet = new Set(variantNames);
    return rows
      .map((r: { entities: unknown }) => ({
        names: toStrArr(r.entities).filter((n: string) => variantSet.has(n)),
      }))
      .filter((r: { names: string[] }) => r.names.length > 0);
  }

  private async retagNetwork(
    tx: Tx,
    table: typeof worldFacts | typeof experiences | typeof observations,
    bankId: string,
    nameMap: Map<string, string>,
  ): Promise<number> {
    const variants = [...nameMap.keys()];
    if (variants.length === 0) return 0;
    const rows = await tx
      .select({ id: table.id, entities: table.entities })
      .from(table)
      .where(eq(table.bankId, bankId));
    let changed = 0;
    for (const row of rows) {
      const names = toStrArr(row.entities);
      if (!names.some((n: string) => nameMap.has(n))) continue;
      const next: string[] = [];
      for (const n of names) {
        const mapped = nameMap.get(n) ?? n;
        if (!next.includes(mapped)) next.push(mapped);
      }
      await tx
        .update(table)
        .set({ entities: next })
        .where(eq(table.id, row.id));
      changed += 1;
    }
    return changed;
  }
}

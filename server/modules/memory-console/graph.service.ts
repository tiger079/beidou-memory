import { Inject, Injectable } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  entities,
  experiences,
  mentalModels,
  observations,
  relations,
  skillCards,
  worldFacts,
} from '@server/database/schema';
import {
  isOpsEntityName,
  isSpeaker,
  type EntityListItem,
  type MemoryGraphMemoryNode,
  type MemoryGraphResponse,
  type RelationEdge,
  type Speaker,
} from '@shared/api.interface';
import { EntitiesService } from './entities.service';
import { toIsoOrNull, toStrArr } from './serialize.util';

const speakerOf = (value: string | null): Speaker | null =>
  value !== null && isSpeaker(value) ? value : null;

const GRAPH_RELATIONS_TOP_N = 300;
const GRAPH_MEMORY_LIMIT = 60;
const GRAPH_OPS_RESERVED_SEATS = 50;
const GRAPH_OPS_EDGES_PER_ENTITY = 2;
const GRAPH_SKILL_EDGES_PER_CARD = 2;

type EntityRow = typeof entities.$inferSelect;
type RelationRow = typeof relations.$inferSelect;

@Injectable()
export class GraphService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly entitiesService: EntitiesService,
  ) {}

  async getGraph(
    bankId: string,
    withMemories: boolean,
  ): Promise<MemoryGraphResponse> {
    const [refCounts, relRows] = await Promise.all([
      this.entitiesService.buildRefCountMap(bankId),
      this.db
        .select()
        .from(relations)
        .where(eq(relations.bankId, bankId))
        .orderBy(desc(relations.createdAt)),
    ]);

    const candidateNames = new Set<string>();
    for (const row of relRows) {
      candidateNames.add(row.src);
      candidateNames.add(row.dst);
    }
    const entityRows: EntityRow[] =
      candidateNames.size > 0
        ? await this.db
            .select()
            .from(entities)
            .where(eq(entities.bankId, bankId))
        : [];
    const byName = new Map<string, EntityRow>();
    for (const row of entityRows) byName.set(row.name, row);

    const refOf = (name: string): number => refCounts.get(name) ?? 0;
    const pairBest = new Map<string, RelationRow>();
    for (const row of relRows) {
      if (row.src === row.dst) continue;
      if (!byName.has(row.src) || !byName.has(row.dst)) continue;
      const key =
        row.src < row.dst
          ? `${row.src}|${row.dst}`
          : `${row.dst}|${row.src}`;
      const prev = pairBest.get(key);
      if (!prev || row.createdAt.getTime() > prev.createdAt.getTime()) {
        pairBest.set(key, row);
      }
    }
    const eligible: RelationRow[] = Array.from(pairBest.values());
    eligible.sort((a: RelationRow, b: RelationRow) => {
      const diff =
        refOf(b.src) + refOf(b.dst) - (refOf(a.src) + refOf(a.dst));
      if (diff !== 0) return diff;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
    const topRelations: RelationRow[] = eligible.slice(
      0,
      GRAPH_RELATIONS_TOP_N,
    );

    const endpointNames = new Set<string>();
    for (const row of topRelations) {
      endpointNames.add(row.src);
      endpointNames.add(row.dst);
    }
    const entityItems: EntityListItem[] = [];
    for (const name of endpointNames) {
      const row = byName.get(name);
      if (!row) continue;
      entityItems.push({
        id: row.id,
        bankId: row.bankId,
        name: row.name,
        aliases: toStrArr(row.aliases),
        refCount: refOf(row.name),
      });
    }
    entityItems.sort((a: EntityListItem, b: EntityListItem) =>
      b.refCount - a.refCount,
    );

    // 技能卡实体保底入图：卡名实体保底为节点，且每卡补 ≤2 条关联边接入记忆网
    const cardRows = await this.db
      .select({
        name: skillCards.name,
        sourceMemoryIds: skillCards.sourceMemoryIds,
      })
      .from(skillCards)
      .where(eq(skillCards.bankId, bankId));
    const shown = new Set(entityItems.map((item: EntityListItem) => item.name));
    const shownIds = new Set(entityItems.map((item: EntityListItem) => item.id));
    const missingNames = [
      ...new Set(
        cardRows
          .map((card: { name: string }) => card.name)
          .filter((name: string) => !shown.has(name) && !byName.has(name)),
      ),
    ];
    if (missingNames.length > 0) {
      const extraRows = await this.db
        .select()
        .from(entities)
        .where(
          and(
            eq(entities.bankId, bankId),
            inArray(entities.name, missingNames),
          ),
        );
      for (const row of extraRows) {
        if (!byName.has(row.name)) byName.set(row.name, row);
      }
    }
    for (const card of cardRows) {
      if (shown.has(card.name)) continue;
      const row = byName.get(card.name);
      if (!row || shownIds.has(row.id)) continue;
      shown.add(card.name);
      shownIds.add(row.id);
      entityItems.push({
        id: row.id,
        bankId: row.bankId,
        name: row.name,
        aliases: toStrArr(row.aliases),
        refCount: refOf(row.name),
        isSkillCard: true,
      });
    }

    const skillCardNames = new Set(
      cardRows.map((card: { name: string }) => card.name),
    );
    for (const item of entityItems) {
      if (skillCardNames.has(item.name)) item.isSkillCard = true;
    }

    const relationItems: RelationEdge[] = topRelations.map(
      (row: RelationRow) => ({
        id: row.id,
        bankId: row.bankId,
        src: row.src,
        dst: row.dst,
        relation: row.relation,
        validFrom: toIsoOrNull(row.validFrom),
      }),
    );

    const shownEdgeIds = new Set(
      relationItems.map((item: RelationEdge) => item.id),
    );
    for (const card of cardRows) {
      const row = byName.get(card.name);
      if (!row) continue;
      const incident = eligible.filter(
        (edge: RelationRow) =>
          !shownEdgeIds.has(edge.id) &&
          (edge.src === card.name || edge.dst === card.name),
      );
      for (const edge of incident.slice(0, GRAPH_SKILL_EDGES_PER_CARD)) {
        shownEdgeIds.add(edge.id);
        relationItems.push({
          id: edge.id,
          bankId: edge.bankId,
          src: edge.src,
          dst: edge.dst,
          relation: edge.relation,
          validFrom: toIsoOrNull(edge.validFrom),
        });
        for (const name of [edge.src, edge.dst]) {
          if (shown.has(name)) continue;
          const endpoint = byName.get(name);
          if (!endpoint || shownIds.has(endpoint.id)) continue;
          shown.add(name);
          shownIds.add(endpoint.id);
          entityItems.push({
            id: endpoint.id,
            bankId: endpoint.bankId,
            name: endpoint.name,
            aliases: toStrArr(endpoint.aliases),
            refCount: refOf(endpoint.name),
          });
        }
      }
    }

    // 设备/系统类实体保底席位：类内 refCount 降序前 50，每实体补权重最高的 ≤2 条边
    const opsCandidates = entityRows
      .filter(
        (row: EntityRow) =>
          !shown.has(row.name) && isOpsEntityName(row.name),
      )
      .sort((a: EntityRow, b: EntityRow) => {
        const diff = refOf(b.name) - refOf(a.name);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      })
      .slice(0, GRAPH_OPS_RESERVED_SEATS);
    for (const row of opsCandidates) {
      if (shown.has(row.name) || shownIds.has(row.id)) continue;
      shown.add(row.name);
      shownIds.add(row.id);
      entityItems.push({
        id: row.id,
        bankId: row.bankId,
        name: row.name,
        aliases: toStrArr(row.aliases),
        refCount: refOf(row.name),
      });
      const incident = eligible.filter(
        (edge: RelationRow) =>
          !shownEdgeIds.has(edge.id) &&
          (edge.src === row.name || edge.dst === row.name),
      );
      for (const edge of incident.slice(0, GRAPH_OPS_EDGES_PER_ENTITY)) {
        shownEdgeIds.add(edge.id);
        relationItems.push({
          id: edge.id,
          bankId: edge.bankId,
          src: edge.src,
          dst: edge.dst,
          relation: edge.relation,
          validFrom: toIsoOrNull(edge.validFrom),
        });
        for (const name of [edge.src, edge.dst]) {
          if (shown.has(name)) continue;
          const endpoint = byName.get(name);
          if (!endpoint || shownIds.has(endpoint.id)) continue;
          shown.add(name);
          shownIds.add(endpoint.id);
          entityItems.push({
            id: endpoint.id,
            bankId: endpoint.bankId,
            name: endpoint.name,
            aliases: toStrArr(endpoint.aliases),
            refCount: refOf(endpoint.name),
          });
        }
      }
    }

    const skillSourceIds = [
      ...new Set(
        cardRows.flatMap((card: { sourceMemoryIds: unknown }) =>
          toStrArr(card.sourceMemoryIds),
        ),
      ),
    ];
    const memories: MemoryGraphMemoryNode[] = withMemories
      ? await this.loadMemories(bankId, skillSourceIds)
      : [];

    return { entities: entityItems, relations: relationItems, memories };
  }

  private async loadMemories(
    bankId: string,
    skillSourceIds: string[],
  ): Promise<MemoryGraphMemoryNode[]> {
    const [factRows, expRows, obsRows, mmRows] = await Promise.all([
      this.db
        .select({
          id: worldFacts.id,
          content: worldFacts.content,
          entities: worldFacts.entities,
          speaker: worldFacts.speaker,
        })
        .from(worldFacts)
        .where(eq(worldFacts.bankId, bankId))
        .orderBy(desc(worldFacts.createdAt))
        .limit(GRAPH_MEMORY_LIMIT),
      this.db
        .select({
          id: experiences.id,
          content: experiences.content,
          entities: experiences.entities,
          speaker: experiences.speaker,
        })
        .from(experiences)
        .where(eq(experiences.bankId, bankId))
        .orderBy(desc(experiences.createdAt))
        .limit(GRAPH_MEMORY_LIMIT),
      this.db
        .select({
          id: observations.id,
          statement: observations.statement,
          speaker: observations.speaker,
        })
        .from(observations)
        .where(eq(observations.bankId, bankId))
        .orderBy(desc(observations.createdAt))
        .limit(GRAPH_MEMORY_LIMIT),
      this.db
        .select({ id: mentalModels.id, question: mentalModels.question })
        .from(mentalModels)
        .where(eq(mentalModels.bankId, bankId))
        .orderBy(desc(mentalModels.createdAt))
        .limit(GRAPH_MEMORY_LIMIT),
    ]);

    const factIds = new Set(factRows.map((row) => row.id));
    const missingSourceIds = skillSourceIds.filter(
      (id: string) => !factIds.has(id),
    );
    const sourceRows =
      missingSourceIds.length > 0
        ? await this.db
            .select({
              id: worldFacts.id,
              content: worldFacts.content,
              entities: worldFacts.entities,
              speaker: worldFacts.speaker,
            })
            .from(worldFacts)
            .where(
              and(
                eq(worldFacts.bankId, bankId),
                inArray(worldFacts.id, missingSourceIds),
              ),
            )
        : [];

    const memories: MemoryGraphMemoryNode[] = [
      ...[...factRows, ...sourceRows].map(
        (row): MemoryGraphMemoryNode => ({
          network: 'world_fact',
          id: row.id,
          content: row.content,
          entities: toStrArr(row.entities),
          speaker: speakerOf(row.speaker),
        }),
      ),
      ...expRows.map(
        (row): MemoryGraphMemoryNode => ({
          network: 'experience',
          id: row.id,
          content: row.content,
          entities: toStrArr(row.entities),
          speaker: speakerOf(row.speaker),
        }),
      ),
      ...obsRows.map(
        (row): MemoryGraphMemoryNode => ({
          network: 'observation',
          id: row.id,
          content: row.statement,
          entities: [],
          speaker: speakerOf(row.speaker),
        }),
      ),
      ...mmRows.map(
        (row): MemoryGraphMemoryNode => ({
          network: 'mental_model',
          id: row.id,
          content: row.question,
          entities: [],
          speaker: null,
        }),
      ),
    ];
    return memories;
  }
}
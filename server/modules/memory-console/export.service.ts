import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { asc, eq } from 'drizzle-orm';
import {
  banks,
  contentRefs,
  entities,
  relations,
  skillEvents,
} from '@server/database/schema';
import type {
  BankExportContentRef,
  BankExportCounts,
  BankExportResponse,
  BankExportSection,
  EntityListItem,
  Experience,
  MemoryBank,
  MentalModel,
  Observation,
  PageResult,
  RelationEdge,
  SkillCardView,
  SkillEventItem,
  WorldFact,
} from '@shared/api.interface';
import { EntitiesService } from './entities.service';
import { MentalModelsService } from './mental-models.service';
import { NetworksService } from './networks.service';
import {
  serializeMemoryBank,
  serializeSkillEvent,
} from './console-mappers';
import { toIsoOrNull, toStrArr } from './serialize.util';
import { isSpeaker, type Speaker } from '@shared/api.interface';

const speakerOf = (value: string | null): Speaker | null =>
  value !== null && isSpeaker(value) ? value : null;
import { SkillCardsService } from './skill-cards.service';
import type { PageCursor } from './page-cursor';

const EXPORT_BATCH = 1000;
const ALL_SECTIONS: BankExportSection[] = [
  'profile',
  'networks',
  'graph',
  'skills',
];

/**
 * 游标分页全量取数：offset 分页在头部插入/并发删除时会跳过边界行，
 * 所以按列表排序 (createdAt DESC, id DESC) 的 keyset 游标向前翻，
 * 直到返回不足一页为止；每次重跑都重新读库，不用 total 提前收尾。
 */
async function collectAll<T extends { id: string; createdAt: string }>(
  fetchPage: (
    cursor: PageCursor | undefined,
    pageSize: number,
  ) => Promise<PageResult<T>>,
): Promise<T[]> {
  const byId = new Map<string, T>();
  let cursor: PageCursor | undefined;
  for (let page = 1; page <= EXPORT_MAX_PAGES; page += 1) {
    const before = byId.size;
    const res: PageResult<T> = await fetchPage(cursor, EXPORT_BATCH);
    for (const item of res.items) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    if (res.items.length < EXPORT_BATCH) break;
    if (byId.size === before) break;
    const last = res.items[res.items.length - 1];
    cursor = { createdAt: last.createdAt, id: last.id };
  }
  return [...byId.values()];
}

const EXPORT_MAX_PAGES = 1000;

@Injectable()
export class ExportService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly networksService: NetworksService,
    private readonly mentalModelsService: MentalModelsService,
    private readonly entitiesService: EntitiesService,
    private readonly skillCardsService: SkillCardsService,
  ) {}

  async buildExport(
    bankId: string,
    sections?: BankExportSection[],
  ): Promise<BankExportResponse> {
    const active: BankExportSection[] =
      sections && sections.length > 0 ? sections : ALL_SECTIONS;
    const has = (section: BankExportSection): boolean => active.includes(section);

    const bank = await this.fetchBank(bankId);
    const counts: BankExportCounts = {
      worldFacts: 0,
      experiences: 0,
      observations: 0,
      mentalModels: 0,
      entities: 0,
      relations: 0,
      skillCards: 0,
      skillEvents: 0,
      contentRefs: 0,
    };
    const response: BankExportResponse = {
      exportedAt: new Date().toISOString(),
      bank,
      sections: active,
      counts,
    };

    if (has('networks')) {
      const [worldFacts, experiences, observations, mentalModels, refs] =
        await Promise.all([
          collectAll<WorldFact>((cursor, size) =>
            this.networksService.listFacts(bankId, 1, size, undefined, cursor),
          ),
          collectAll<Experience>((cursor, size) =>
            this.networksService.listExperiences(
              bankId,
              1,
              size,
              undefined,
              cursor,
            ),
          ),
          collectAll<Observation>((cursor, size) =>
            this.networksService.listObservations(
              bankId,
              1,
              size,
              undefined,
              cursor,
            ),
          ),
          collectAll<MentalModel>((cursor, size) =>
            this.mentalModelsService.list(bankId, 1, size, undefined, cursor),
          ),
          this.fetchAllContentRefs(bankId),
        ]);
      response.networks = {
        worldFacts,
        experiences,
        observations,
        mentalModels,
        contentRefs: refs,
      };
      counts.worldFacts = worldFacts.length;
      counts.experiences = experiences.length;
      counts.observations = observations.length;
      counts.mentalModels = mentalModels.length;
      counts.contentRefs = refs.length;
    }

    if (has('graph')) {
      const [entityRows, relationRows] = await Promise.all([
        this.fetchAllEntityRows(bankId),
        this.fetchAllRelations(bankId),
      ]);
      const counter = await this.entitiesService.buildRefCountMap(bankId);
      const entityItems: EntityListItem[] = entityRows.map((row) => ({
        id: row.id,
        bankId: row.bankId,
        name: row.name,
        aliases: toStrArr(row.aliases),
        refCount: counter.get(row.name) ?? 0,
      }));
      response.graph = { entities: entityItems, relations: relationRows };
      counts.entities = entityItems.length;
      counts.relations = relationRows.length;
    }

    if (has('skills')) {
      const cards = await collectAll<SkillCardView>((cursor, size) =>
        this.skillCardsService.list(
          bankId,
          1,
          size,
          undefined,
          undefined,
          cursor,
        ),
      );
      const events = await this.fetchAllSkillEvents(bankId);
      response.skills = { cards, events };
      counts.skillCards = cards.length;
      counts.skillEvents = events.length;
    }

    return response;
  }

  private async fetchBank(bankId: string): Promise<MemoryBank> {
    const rows = await this.db
      .select()
      .from(banks)
      .where(eq(banks.id, bankId));
    if (rows.length === 0) {
      throw new NotFoundException('记忆库不存在');
    }
    return serializeMemoryBank(rows[0]);
  }

  private async fetchAllEntityRows(
    bankId: string,
  ): Promise<(typeof entities.$inferSelect)[]> {
    const out: (typeof entities.$inferSelect)[] = [];
    let offset = 0;
    for (;;) {
      const rows = await this.db
        .select()
        .from(entities)
        .where(eq(entities.bankId, bankId))
        .orderBy(asc(entities.createdAt), asc(entities.id))
        .limit(EXPORT_BATCH)
        .offset(offset);
      out.push(...rows);
      if (rows.length < EXPORT_BATCH) break;
      offset += EXPORT_BATCH;
    }
    return out;
  }

  private async fetchAllRelations(bankId: string): Promise<RelationEdge[]> {
    const out: RelationEdge[] = [];
    let offset = 0;
    for (;;) {
      const rows = await this.db
        .select()
        .from(relations)
        .where(eq(relations.bankId, bankId))
        .orderBy(asc(relations.createdAt), asc(relations.id))
        .limit(EXPORT_BATCH)
        .offset(offset);
      for (const row of rows) {
        out.push({
          id: row.id,
          bankId: row.bankId,
          src: row.src,
          dst: row.dst,
          relation: row.relation,
          validFrom: toIsoOrNull(row.validFrom),
          relationType: row.relationType,
          linkFamily: row.linkFamily,
        });
      }
      if (rows.length < EXPORT_BATCH) break;
      offset += EXPORT_BATCH;
    }
    return out;
  }

  private async fetchAllContentRefs(
    bankId: string,
  ): Promise<BankExportContentRef[]> {
    const out: BankExportContentRef[] = [];
    let offset = 0;
    for (;;) {
      const rows = await this.db
        .select({
          id: contentRefs.id,
          refType: contentRefs.refType,
          source: contentRefs.source,
          fulltext: contentRefs.fulltext,
          charCount: contentRefs.charCount,
          createdAt: contentRefs.createdAt,
          speaker: contentRefs.speaker,
          context: contentRefs.context,
          tags: contentRefs.tags,
        })
        .from(contentRefs)
        .where(eq(contentRefs.bankId, bankId))
        .orderBy(asc(contentRefs.createdAt), asc(contentRefs.id))
        .limit(EXPORT_BATCH)
        .offset(offset);
      for (const row of rows) {
        out.push({
          id: row.id,
          refType: row.refType,
          source: row.source,
          fulltext: row.fulltext,
          charCount: row.charCount,
          createdAt: row.createdAt.toISOString(),
          speaker: speakerOf(row.speaker),
          context: row.context ?? null,
          tags: toStrArr(row.tags),
        });
      }
      if (rows.length < EXPORT_BATCH) break;
      offset += EXPORT_BATCH;
    }
    return out;
  }

  private async fetchAllSkillEvents(bankId: string): Promise<SkillEventItem[]> {
    const out: SkillEventItem[] = [];
    let offset = 0;
    for (;;) {
      const rows = await this.db
        .select()
        .from(skillEvents)
        .where(eq(skillEvents.bankId, bankId))
        .orderBy(asc(skillEvents.createdAt), asc(skillEvents.id))
        .limit(EXPORT_BATCH)
        .offset(offset);
      for (const row of rows) {
        out.push(serializeSkillEvent(row));
      }
      if (rows.length < EXPORT_BATCH) break;
      offset += EXPORT_BATCH;
    }
    return out;
  }
}

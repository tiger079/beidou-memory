import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import type {
  BankExportContentRef,
  BankExportCounts,
  BankExportResponse,
  BankImportReq,
  BankImportResult,
  Experience,
  MentalModel,
  Observation,
  SkillCardView,
  SkillEventItem,
  WorldFact,
} from '@shared/api.interface';
import { isSkillCardStatus, isSkillEventType } from '@shared/api.interface';
import { isSpeaker, type Speaker } from '@shared/api.interface';
import {
  classifyRelation,
  familyOf,
  isLinkFamily,
  isRelationType,
} from '@shared/relation-taxonomy';
import {
  banks,
  contentRefs,
  entities,
  experiences,
  mentalModels,
  observations,
  relations,
  skillCards,
  skillEvents,
  worldFacts,
} from '@server/database/schema';
import { deleteBankCascade } from './bank-cascade.shared';
import { bm25TermsOf } from './bm25-tokenize';
import { sanitizeUtf8 } from './text-sanitize';
import {
  normalizeDecisionGuidance,
  normalizeExamples,
  normalizeParameters,
  normalizeProcedure,
} from './skill-card.util';
import { serializeMemoryBank } from '../memory-console/console-mappers';

const IMPORT_BATCH = 200;
const MAX_IMPORT_ROWS = 100000;
const DATE_PRECISIONS = ['day', 'month', 'year'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 段存在时必备键必须也是数组：缺键会在下游 map/for-of 上抛 TypeError 并级联清库 */
function requireSectionKeys(
  data: Record<string, unknown>,
  section: string,
  keys: string[],
): void {
  const value = data[section];
  if (value === undefined) return;
  if (!isRecord(value)) return;
  for (const key of keys) {
    if (!Array.isArray(value[key])) {
      throw new BadRequestException(
        `导出文件 ${section} 段缺少必需数组字段 ${key}`,
      );
    }
  }
}

const strArr = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x: unknown): x is string => typeof x === 'string')
    : [];

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const strOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' ? v : null;

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

const bool = (v: unknown, fallback: boolean): boolean =>
  typeof v === 'boolean' ? v : fallback;

const isoDate = (v: unknown): Date | null => {
  if (typeof v !== 'string' || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** v1.94.0 说话人：老导出文件无此字段时落 null（不猜、不兜底成某一角色） */
const speakerOf = (v: unknown): Speaker | null =>
  typeof v === 'string' && isSpeaker(v) ? v : null;

/** v1.94.0 标签：非数组或含非字符串元素一律视为空数组 */
const tagsOf = (v: unknown): string[] =>
  strArr(v)
    .map((t: string) => sanitizeUtf8(t).trim())
    .filter((t: string) => t.length > 0);

const contextOf = (v: unknown): string | null => {
  const value = strOrNull(v);
  return value === null ? null : sanitizeUtf8(value);
};

/**
 * 记忆行 id 全库唯一（world_facts_pkey 等不含 bank_id），源库健在时保留原 id
 * 必撞主键。导入一律重新分配 id，并用本映射同步改写跨表引用，
 * 使 sourceIds / sourceMemoryIds / skillId / refId 在新库内仍指向正确行。
 */
class IdRemap {
  private readonly map = new Map<string, string>();

  assign(oldId: string): string {
    const existing = this.map.get(oldId);
    if (existing !== undefined) return existing;
    const next = randomUUID();
    this.map.set(oldId, next);
    return next;
  }

  /** 引用改写：映射不到的 id 直接丢弃（源行不在本次载荷内，留着必悬空） */
  translate(ids: string[]): string[] {
    const out: string[] = [];
    for (const id of ids) {
      const next = this.map.get(id);
      if (next !== undefined) out.push(next);
    }
    return out;
  }

  translateOne(id: string | null | undefined): string | null {
    if (typeof id !== 'string' || id === '') return null;
    return this.map.get(id) ?? null;
  }
}

function validatePayload(data: unknown): BankExportResponse {
  if (!isRecord(data) || !isRecord(data.bank) || !str(data.bank.id)) {
    throw new BadRequestException(
      '文件不是有效的北斗导出 JSON（缺少 bank 字段）',
    );
  }
  let total = 0;
  for (const key of ['networks', 'graph', 'skills']) {
    const section = data[key];
    if (section === undefined) continue;
    if (!isRecord(section)) {
      throw new BadRequestException(`导出文件 ${key} 段格式非法`);
    }
    for (const value of Object.values(section)) {
      if (!Array.isArray(value)) {
        throw new BadRequestException(`导出文件 ${key} 段包含非数组字段`);
      }
      total += value.length;
    }
  }
  if (total > MAX_IMPORT_ROWS) {
    throw new BadRequestException(
      `导出文件条目数 ${total} 超过单次导入上限 ${MAX_IMPORT_ROWS}`,
    );
  }
  requireSectionKeys(data, 'networks', [
    'worldFacts',
    'experiences',
    'observations',
    'mentalModels',
  ]);
  requireSectionKeys(data, 'graph', ['entities', 'relations']);
  requireSectionKeys(data, 'skills', ['cards', 'events']);
  return data as unknown as BankExportResponse;
}

@Injectable()
export class BankImportService {
  private readonly logger = new Logger(BankImportService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async importBank(req: BankImportReq): Promise<BankImportResult> {
    const data = validatePayload(req.data);
    const bank = data.bank;
    const name = (req.name ?? bank.name ?? '').trim();
    if (name === '') {
      throw new BadRequestException('导入库名称不能为空');
    }
    if (name.length > 100) {
      throw new BadRequestException('导入库名称不能超过 100 字符');
    }

    const networks = data.networks;
    const graph = data.graph;
    const skills = data.skills;
    const imported: BankExportCounts = {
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
    const refs = new IdRemap();
    const memories = new IdRemap();
    const cards = new IdRemap();

    let createdBankId: string | null = null;
    try {
      const bankRows = await this.db
        .insert(banks)
        .values({
          name,
          background: str(bank.background),
          skepticism: num(bank.skepticism, 50),
          literalism: num(bank.literalism, 50),
          empathy: num(bank.empathy, 50),
          isShared: bool(bank.isShared, false),
          recallPruneEnabled: bool(bank.recallPruneEnabled, true),
          recallDedupEnabled: bool(bank.recallDedupEnabled, true),
          preferObservations: bool(bank.preferObservations, false),
          recallGateEnabled: bool(bank.recallGateEnabled, true),
          recallMinScore:
            typeof bank.recallMinScore === 'number' ? bank.recallMinScore : null,
          recallSkillGateEnabled: bool(bank.recallSkillGateEnabled, false),
          recallGraphEnabled: bool(bank.recallGraphEnabled, false),
          linkIncrementalOnRetain: bool(bank.linkIncrementalOnRetain, false),
          linkSemanticThreshold:
            typeof bank.linkSemanticThreshold === 'number'
              ? bank.linkSemanticThreshold
              : null,
        })
        .returning();
      const newBank = bankRows[0];
      createdBankId = newBank.id;
      const bankId = newBank.id;

      if (networks) {
        imported.contentRefs = await this.insertContentRefs(
          bankId,
          networks.contentRefs ?? [],
          refs,
        );
        imported.worldFacts = await this.insertWorldFacts(
          bankId,
          networks.worldFacts,
          memories,
          refs,
        );
        imported.experiences = await this.insertExperiences(
          bankId,
          networks.experiences,
          memories,
          refs,
        );
        imported.observations = await this.insertObservations(
          bankId,
          networks.observations,
          memories,
        );
        imported.mentalModels = await this.insertMentalModels(
          bankId,
          networks.mentalModels,
        );
      }

      if (graph) {
        imported.entities = await this.insertEntities(bankId, graph.entities);
        imported.relations = await this.insertRelations(bankId, graph.relations);
      }

      if (skills) {
        imported.skillCards = await this.insertSkillCards(
          bankId,
          skills.cards,
          cards,
          memories,
        );
        imported.skillEvents = await this.insertSkillEvents(
          bankId,
          skills.events,
          cards,
        );
      }

      const finalRows = await this.db
        .select()
        .from(banks)
        .where(eq(banks.id, bankId));
      this.logger.log(
        `记忆库导入完成 bankId=${bankId} name=${name} counts=${JSON.stringify(imported)}`,
      );
      return {
        bank: serializeMemoryBank(finalRows[0] ?? newBank),
        imported,
      };
    } catch (err) {
      if (createdBankId !== null) {
        try {
          await deleteBankCascade(this.db, createdBankId);
        } catch (cleanupErr) {
          this.logger.error(
            `导入失败后清理残留库失败 bankId=${createdBankId}`,
            cleanupErr instanceof Error ? cleanupErr.stack : String(cleanupErr),
          );
        }
      }
      throw err;
    }
  }

  private async insertBatches<T>(
    rows: T[],
    insert: (batch: T[]) => Promise<unknown>,
  ): Promise<number> {
    for (let i = 0; i < rows.length; i += IMPORT_BATCH) {
      await insert(rows.slice(i, i + IMPORT_BATCH));
    }
    return rows.length;
  }

  private async insertContentRefs(
    bankId: string,
    items: BankExportContentRef[],
    refs: IdRemap,
  ): Promise<number> {
    const values = items.map((ref: BankExportContentRef) => ({
      id: refs.assign(ref.id),
      bankId,
      refType: str(ref.refType) || 'degraded_fulltext',
      source: strOrNull(ref.source),
      fulltext: sanitizeUtf8(str(ref.fulltext)),
      charCount: num(ref.charCount, str(ref.fulltext).length),
      createdAt: isoDate(ref.createdAt) ?? new Date(),
      speaker: speakerOf(ref.speaker),
      tags: tagsOf(ref.tags),
      context: contextOf(ref.context),
    }));
    return this.insertBatches(values, (batch) =>
      this.db.insert(contentRefs).values(batch),
    );
  }

  private async insertWorldFacts(
    bankId: string,
    facts: WorldFact[],
    memories: IdRemap,
    refs: IdRemap,
  ): Promise<number> {
    const now = new Date();
    const values = facts.map((fact: WorldFact) => {
      const content = sanitizeUtf8(str(fact.content));
      const precision = strOrNull(fact.datePrecision);
      const startAt = isoDate(fact.occurredAt);
      const endAt = isoDate(fact.occurredEnd);
      return {
        id: memories.assign(fact.id),
        bankId,
        content,
        source: str(fact.source).slice(0, 255) || 'import',
        occurredAt: startAt,
        occurredEnd:
          startAt !== null && endAt !== null && endAt > startAt
            ? endAt
            : null,
        entities: strArr(fact.entities),
        causedBy: strArr(fact.causedBy).map((c: string) => sanitizeUtf8(c)),
        bm25Terms: bm25TermsOf(content),
        refId: refs.translateOne(fact.refId),
        datePrecision:
          precision !== null && DATE_PRECISIONS.includes(precision)
            ? precision
            : null,
        entitiesBackfilledAt: now,
        createdAt: isoDate(fact.createdAt) ?? now,
        speaker: speakerOf(fact.speaker),
        tags: tagsOf(fact.tags),
        context: contextOf(fact.context),
      };
    });
    return this.insertBatches(values, (batch) =>
      this.db.insert(worldFacts).values(batch),
    );
  }

  private async insertExperiences(
    bankId: string,
    items: Experience[],
    memories: IdRemap,
    refs: IdRemap,
  ): Promise<number> {
    const now = new Date();
    const values = items.map((exp: Experience) => {
      const content = sanitizeUtf8(str(exp.content));
      const expStart = isoDate(exp.occurredAt);
      const expEnd = isoDate(exp.occurredEnd);
      return {
        id: memories.assign(exp.id),
        bankId,
        content,
        agent: str(exp.agent).slice(0, 255) || 'import',
        taskId: strOrNull(exp.taskId)?.slice(0, 255) ?? null,
        occurredAt: expStart,
        occurredEnd:
          expStart !== null && expEnd !== null && expEnd > expStart
            ? expEnd
            : null,
        entities: strArr(exp.entities),
        bm25Terms: bm25TermsOf(content),
        refId: refs.translateOne(exp.refId),
        entitiesBackfilledAt: now,
        createdAt: isoDate(exp.createdAt) ?? now,
        speaker: speakerOf(exp.speaker),
        tags: tagsOf(exp.tags),
        context: contextOf(exp.context),
      };
    });
    return this.insertBatches(values, (batch) =>
      this.db.insert(experiences).values(batch),
    );
  }

  private async insertObservations(
    bankId: string,
    items: Observation[],
    memories: IdRemap,
  ): Promise<number> {
    const now = new Date();
    const values = items.map((obs: Observation) => {
      const statement = sanitizeUtf8(str(obs.statement));
      return {
        id: memories.assign(obs.id),
        bankId,
        statement,
        confidence: num(obs.confidence, 0.5),
        evidence: strArr(obs.evidence).map((e: string) => sanitizeUtf8(e)),
        proofCount: num(obs.proofCount, 1),
        sourceIds: memories.translate(strArr(obs.sourceIds)),
        entities: strArr(obs.entities),
        bm25Terms: bm25TermsOf(statement),
        occurredAt: isoDate(obs.occurredAt),
        entitiesBackfilledAt: now,
        createdAt: isoDate(obs.createdAt) ?? now,
        updatedAt: isoDate(obs.updatedAt) ?? now,
        speaker: speakerOf(obs.speaker),
        tags: tagsOf(obs.tags),
        context: contextOf(obs.context),
      };
    });
    return this.insertBatches(values, (batch) =>
      this.db.insert(observations).values(batch),
    );
  }

  private async insertMentalModels(
    bankId: string,
    items: MentalModel[],
  ): Promise<number> {
    const values = items.map((model: MentalModel) => ({
      id: randomUUID(),
      bankId,
      question: sanitizeUtf8(str(model.question)),
      answer: sanitizeUtf8(str(model.answer)),
      refreshedAt: isoDate(model.refreshedAt),
      history: Array.isArray(model.history) ? model.history.filter(isRecord) : [],
      createdAt: isoDate(model.createdAt) ?? new Date(),
      speaker: speakerOf(model.speaker),
      tags: tagsOf(model.tags),
      context: contextOf(model.context),
    }));
    return this.insertBatches(values, (batch) =>
      this.db.insert(mentalModels).values(batch),
    );
  }

  private async insertEntities(
    bankId: string,
    items: { id: string; name: string; aliases: string[] }[],
  ): Promise<number> {
    const seen = new Set<string>();
    const values: (typeof entities.$inferInsert)[] = [];
    for (const item of items) {
      const name = str(item.name).slice(0, 255);
      const key = name.toLowerCase();
      if (name === '' || seen.has(key)) continue;
      seen.add(key);
      values.push({
        id: randomUUID(),
        bankId,
        name: sanitizeUtf8(name),
        aliases: strArr(item.aliases).map((a: string) => sanitizeUtf8(a)),
        createdAt: new Date(),
      });
    }
    return this.insertBatches(values, (batch) =>
      this.db.insert(entities).values(batch),
    );
  }

  private async insertRelations(
    bankId: string,
    items: {
      id: string;
      src: string;
      dst: string;
      relation: string;
      validFrom: string | null;
      relationType?: string | null;
      linkFamily?: string | null;
    }[],
  ): Promise<number> {
    const values = items.map((rel) => {
      const relation = sanitizeUtf8(str(rel.relation).slice(0, 255));
      const rawType = rel.relationType ?? '';
      const relationType = isRelationType(rawType)
        ? rawType
        : classifyRelation(relation);
      const rawFamily = rel.linkFamily ?? '';
      const linkFamily = isLinkFamily(rawFamily)
        ? rawFamily
        : familyOf(relationType);
      return {
        id: randomUUID(),
        bankId,
        src: sanitizeUtf8(str(rel.src).slice(0, 255)),
        dst: sanitizeUtf8(str(rel.dst).slice(0, 255)),
        relation,
        validFrom: isoDate(rel.validFrom),
        relationType,
        linkFamily,
        createdAt: new Date(),
      };
    });
    return this.insertBatches(values, (batch) =>
      this.db.insert(relations).values(batch),
    );
  }

  private async insertSkillCards(
    bankId: string,
    items: SkillCardView[],
    cards: IdRemap,
    memories: IdRemap,
  ): Promise<number> {
    const seen = new Set<string>();
    const values: (typeof skillCards.$inferInsert)[] = [];
    for (const card of items) {
      const name = str(card.name).slice(0, 255);
      const key = name.toLowerCase();
      if (name === '' || seen.has(key)) continue;
      seen.add(key);
      values.push({
        id: cards.assign(card.id),
        bankId,
        name: sanitizeUtf8(name),
        invocationGuide:
          card.invocationGuide === null
            ? null
            : sanitizeUtf8(str(card.invocationGuide)),
        procedureJson: normalizeProcedure(card.procedure),
        parametersJson: normalizeParameters(card.parameters),
        examplesJson: normalizeExamples(card.examples),
        decisionGuidanceJson: normalizeDecisionGuidance(
          card.decisionGuidance ?? undefined,
        ),
        eta: num(card.eta, 0.5),
        trialsAttempted: num(card.trialsAttempted, 0),
        trialsPassed: num(card.trialsPassed, 0),
        status: isSkillCardStatus(card.status) ? card.status : 'candidate',
        sourceMemoryIds: memories.translate(strArr(card.sourceMemoryIds)),
        version: num(card.version, 1),
        lastUsedAt: isoDate(card.lastUsedAt),
        createdAt: isoDate(card.createdAt) ?? new Date(),
        updatedAt: isoDate(card.updatedAt) ?? new Date(),
      });
    }
    return this.insertBatches(values, (batch) =>
      this.db.insert(skillCards).values(batch),
    );
  }

  private async insertSkillEvents(
    bankId: string,
    events: SkillEventItem[],
    cards: IdRemap,
  ): Promise<number> {
    const values = events
      .filter((event: SkillEventItem) => isSkillEventType(event.eventType))
      .map((event: SkillEventItem) => {
        const skillId = cards.translateOne(event.skillId);
        if (skillId === null) return null;
        return {
          id: randomUUID(),
          bankId,
          skillId,
          eventType: event.eventType,
          payloadJson: isRecord(event.payload) ? event.payload : {},
          createdAt: isoDate(event.createdAt) ?? new Date(),
        };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    return this.insertBatches(values, (batch) =>
      this.db.insert(skillEvents).values(batch),
    );
  }
}

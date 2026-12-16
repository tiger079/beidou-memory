import { Inject, Injectable } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  and,
  count,
  desc,
  eq,
  getTableColumns,
  ilike,
  lt,
  or,
  type SQL,
} from 'drizzle-orm';
import { containsPattern } from '@server/common/utils/like-pattern';
import {
  experiences,
  observations,
  worldFacts,
} from '@server/database/schema';
import type {
  Experience,
  Observation,
  PageResult,
  WorldFact,
} from '@shared/api.interface';
import { toIso, toIsoOrNull, toStrArr } from './serialize.util';
import { isSpeaker, type Speaker } from '@shared/api.interface';

const speakerOf = (value: string | null): Speaker | null =>
  value !== null && isSpeaker(value) ? value : null;
import type { PageCursor } from './page-cursor';

/** 列投影：排除 embedding（vector 文本形态约 15-20KB/行），列表与导出只需业务字段 */
const { embedding: _factEmbedding, ...factColumns } =
  getTableColumns(worldFacts);
const { embedding: _expEmbedding, ...expColumns } = getTableColumns(experiences);
const { embedding: _obsEmbedding, ...obsColumns } = getTableColumns(observations);

@Injectable()
export class NetworksService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  async listFacts(
    bankId: string,
    page: number,
    pageSize: number,
    keyword?: string,
    cursor?: PageCursor,
    speaker?: Speaker,
  ): Promise<PageResult<WorldFact>> {
    const conditions: (SQL | undefined)[] = [eq(worldFacts.bankId, bankId)];
    if (keyword) {
      conditions.push(ilike(worldFacts.content, containsPattern(keyword)));
    }
    if (speaker !== undefined) {
      conditions.push(eq(worldFacts.speaker, speaker));
    }
    if (cursor) {
      const at = new Date(cursor.createdAt);
      conditions.push(
        or(
          lt(worldFacts.createdAt, at),
          and(eq(worldFacts.createdAt, at), lt(worldFacts.id, cursor.id)),
        ),
      );
    }
    const where = and(...conditions);
    const total = cursor
      ? 0
      : ((await this.db.select({ count: count() }).from(worldFacts).where(where))[0]
          ?.count ?? 0);
    const rows = await this.db
      .select(factColumns)
      .from(worldFacts)
      .where(where)
      .orderBy(desc(worldFacts.createdAt), desc(worldFacts.id))
      .limit(pageSize)
      .offset(cursor ? 0 : (page - 1) * pageSize);
    const items: WorldFact[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      content: row.content,
      source: row.source,
      occurredAt: toIsoOrNull(row.occurredAt),
      entities: toStrArr(row.entities),
      causedBy: toStrArr(row.causedBy),
      refId: row.refId,
      datePrecision: row.datePrecision,
      occurredEnd: toIsoOrNull(row.occurredEnd),
      speaker: speakerOf(row.speaker),
      context: row.context ?? null,
      tags: toStrArr(row.tags),
      createdAt: toIso(row.createdAt),
    }));
    return { items, total, page, pageSize };
  }

  async listExperiences(
    bankId: string,
    page: number,
    pageSize: number,
    keyword?: string,
    cursor?: PageCursor,
    speaker?: Speaker,
  ): Promise<PageResult<Experience>> {
    const conditions: (SQL | undefined)[] = [eq(experiences.bankId, bankId)];
    if (keyword) {
      conditions.push(ilike(experiences.content, containsPattern(keyword)));
    }
    if (speaker !== undefined) {
      conditions.push(eq(experiences.speaker, speaker));
    }
    if (cursor) {
      const at = new Date(cursor.createdAt);
      conditions.push(
        or(
          lt(experiences.createdAt, at),
          and(eq(experiences.createdAt, at), lt(experiences.id, cursor.id)),
        ),
      );
    }
    const where = and(...conditions);
    const total = cursor
      ? 0
      : ((await this.db.select({ count: count() }).from(experiences).where(where))[0]
          ?.count ?? 0);
    const rows = await this.db
      .select(expColumns)
      .from(experiences)
      .where(where)
      .orderBy(desc(experiences.createdAt), desc(experiences.id))
      .limit(pageSize)
      .offset(cursor ? 0 : (page - 1) * pageSize);
    const items: Experience[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      content: row.content,
      agent: row.agent,
      taskId: row.taskId,
      occurredAt: toIsoOrNull(row.occurredAt),
      entities: toStrArr(row.entities),
      refId: row.refId,
      occurredEnd: toIsoOrNull(row.occurredEnd),
      speaker: speakerOf(row.speaker),
      context: row.context ?? null,
      tags: toStrArr(row.tags),
      createdAt: toIso(row.createdAt),
    }));
    return { items, total, page, pageSize };
  }

  async listObservations(
    bankId: string,
    page: number,
    pageSize: number,
    keyword?: string,
    cursor?: PageCursor,
    speaker?: Speaker,
  ): Promise<PageResult<Observation>> {
    const conditions: (SQL | undefined)[] = [eq(observations.bankId, bankId)];
    if (keyword) {
      conditions.push(ilike(observations.statement, containsPattern(keyword)));
    }
    if (speaker !== undefined) {
      conditions.push(eq(observations.speaker, speaker));
    }
    if (cursor) {
      const at = new Date(cursor.createdAt);
      conditions.push(
        or(
          lt(observations.createdAt, at),
          and(eq(observations.createdAt, at), lt(observations.id, cursor.id)),
        ),
      );
    }
    const where = and(...conditions);
    const total = cursor
      ? 0
      : ((await this.db.select({ count: count() }).from(observations).where(where))[0]
          ?.count ?? 0);
    const rows = await this.db
      .select(obsColumns)
      .from(observations)
      .where(where)
      .orderBy(desc(observations.createdAt), desc(observations.id))
      .limit(pageSize)
      .offset(cursor ? 0 : (page - 1) * pageSize);
    const items: Observation[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      statement: row.statement,
      confidence: row.confidence,
      evidence: toStrArr(row.evidence),
      proofCount: row.proofCount,
      sourceIds: toStrArr(row.sourceIds),
      entities: toStrArr(row.entities),
      occurredAt: toIsoOrNull(row.occurredAt),
      speaker: speakerOf(row.speaker),
      context: row.context ?? null,
      tags: toStrArr(row.tags),
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    }));
    return { items, total, page, pageSize };
  }
}

import { Inject, Injectable } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, count, desc, eq, ilike, sql } from 'drizzle-orm';
import { containsPattern } from '@server/common/utils/like-pattern';
import { entities, relations } from '@server/database/schema';
import type { EntityListItem, PageResult, RelationEdge } from '@shared/api.interface';
import { toIsoOrNull, toStrArr } from './serialize.util';

const RELATIONS_LIMIT = 500;

interface RefCountRow {
  name: string;
  refCount: number;
}

@Injectable()
export class EntitiesService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  async list(
    bankId: string,
    page: number,
    pageSize: number,
    keyword?: string,
  ): Promise<PageResult<EntityListItem>> {
    const where =
      keyword
        ? and(
            eq(entities.bankId, bankId),
            ilike(entities.name, containsPattern(keyword)),
          )
        : eq(entities.bankId, bankId);
    const countRows = await this.db
      .select({ count: count() })
      .from(entities)
      .where(where);
    const total = countRows[0]?.count ?? 0;
    const rows = await this.db
      .select()
      .from(entities)
      .where(where)
      .orderBy(desc(entities.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const counter = await this.buildRefCountMap(
      bankId,
      rows.map((row: { name: string }) => row.name),
    );

    const items: EntityListItem[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      name: row.name,
      aliases: toStrArr(row.aliases),
      refCount: counter.get(row.name) ?? 0,
    }));
    return { items, total, page, pageSize };
  }

  /**
   * 引用计数：wf.entities + exp.entities + obs.entities 逐元素 + relations 两端点。
   * 不去重、不归一大小写、不排除自环。names 非空时只算这批名字（当页限定）。
   * /entities 列表与星座图节点半径共用此口径，改这里两处同时生效。
   */
  async buildRefCountMap(
    bankId: string,
    names?: string[],
  ): Promise<Map<string, number>> {
    if (names !== undefined && names.length === 0) return new Map();
    const nameFilter =
      names === undefined
        ? sql``
        : sql`WHERE name IN (${sql.join(
            names.map((n: string) => sql`${n}`),
            sql`, `,
          )})`;
    const raw = await this.db.execute(sql`
      WITH refs AS (
        SELECT e AS name
        FROM world_facts, jsonb_array_elements_text(entities) AS e
        WHERE bank_id = ${bankId}
        UNION ALL
        SELECT e AS name
        FROM experiences, jsonb_array_elements_text(entities) AS e
        WHERE bank_id = ${bankId}
        UNION ALL
        SELECT e AS name
        FROM observations, jsonb_array_elements_text(entities) AS e
        WHERE bank_id = ${bankId}
        UNION ALL
        SELECT src AS name FROM relations WHERE bank_id = ${bankId}
        UNION ALL
        SELECT dst AS name FROM relations WHERE bank_id = ${bankId}
      )
      SELECT name, count(*)::int AS "refCount"
      FROM refs
      ${nameFilter}
      GROUP BY name
    `);
    const result: unknown = raw;
    const rows: unknown[] = Array.isArray(result)
      ? Array.isArray(result[0])
        ? (result[result.length - 1] as unknown[])
        : result
      : [];

    const counter = new Map<string, number>();
    for (const row of rows as RefCountRow[]) {
      counter.set(row.name, row.refCount);
    }
    return counter;
  }

  async listRelations(bankId: string): Promise<RelationEdge[]> {
    const rows = await this.db
      .select()
      .from(relations)
      .where(eq(relations.bankId, bankId))
      .orderBy(desc(relations.createdAt))
      .limit(RELATIONS_LIMIT);
    return rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      src: row.src,
      dst: row.dst,
      relation: row.relation,
      validFrom: toIsoOrNull(row.validFrom),
    }));
  }
}

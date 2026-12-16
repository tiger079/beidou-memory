/**
 * 链接层统计：四族记忆级计数 / 实体级族分布 / 谓语细分 / 密度双口径 / 覆盖率。
 * build 与 linkStats 共用 densityPair 唯一公式，byFamily 带合计对账断言。
 */
import { NotFoundException, type Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import {
  banks,
  memoryLinks,
  relations as relationsTable,
} from '@server/database/schema';
import {
  LINK_FAMILIES,
  isRelationType,
  type LinkFamily,
} from '@shared/relation-taxonomy';
import type {
  LinkCoverageWarning,
  LinkFamilyCount,
  LinkStatsResponse,
  RelationTypeCount,
} from '@shared/api.interface';
import { countNetworkRows } from '../../memory/memory-primitives';
import {
  LINK_COVERAGE_WARN_THRESHOLD,
  round1,
  round2,
} from './link-builder.shared';

/** 三网络记忆总数 */
export async function memoryTotal(
  db: PostgresJsDatabase,
  bankId: string,
): Promise<number> {
  return countNetworkRows(db, bankId);
}

export async function familyEdgeCount(
  db: PostgresJsDatabase,
  bankId: string,
  family: LinkFamily,
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(memoryLinks)
    .where(
      and(eq(memoryLinks.bankId, bankId), eq(memoryLinks.linkFamily, family)),
    );
  return Number(row?.total ?? 0);
}

export async function linksByFamily(
  db: PostgresJsDatabase,
  bankId: string,
): Promise<LinkFamilyCount[]> {
  const rows = await db
    .select({ family: memoryLinks.linkFamily, total: count() })
    .from(memoryLinks)
    .where(eq(memoryLinks.bankId, bankId))
    .groupBy(memoryLinks.linkFamily);
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.family, Number(row.total));
  return LINK_FAMILIES.map((family: LinkFamily) => ({
    family,
    count: counts.get(family) ?? 0,
  }));
}

/** 密度双口径：build / linkStats 两条路径共用的唯一公式 */
export function densityPair(
  unitLinkTotal: number,
  entityLinkTotal: number,
  memoryTotalCount: number,
): { densityUnitLinks: number; densityAllLinks: number } {
  const denominator = Math.max(memoryTotalCount, 1);
  return {
    densityUnitLinks: round2(unitLinkTotal / denominator),
    densityAllLinks: round2((entityLinkTotal + unitLinkTotal) / denominator),
  };
}

/**
 * A4：链接层统计。byFamily = memory_links 四族实际行数（与 run.edges 同源）；
 * entityByFamily = relations 实体级族分布，两层分开展示不合并
 */
export async function computeLinkStats(
  db: PostgresJsDatabase,
  logger: Logger,
  bankId: string,
): Promise<LinkStatsResponse> {
  const bankRows = await db
    .select({ id: banks.id })
    .from(banks)
    .where(eq(banks.id, bankId));
  if (bankRows.length === 0) throw new NotFoundException('记忆库不存在');

  const [unitRows, entityFamilyRows, typeRows, entityTotalRow, total, linkedEndpoints] =
    await Promise.all([
      db
        .select({
          family: memoryLinks.linkFamily,
          total: count(),
        })
        .from(memoryLinks)
        .where(eq(memoryLinks.bankId, bankId))
        .groupBy(memoryLinks.linkFamily),
      db
        .select({
          family: relationsTable.linkFamily,
          total: count(),
        })
        .from(relationsTable)
        .where(
          and(
            eq(relationsTable.bankId, bankId),
            sql`link_family IS NOT NULL`,
          ),
        )
        .groupBy(relationsTable.linkFamily),
      db
        .select({ type: relationsTable.relationType, total: count() })
        .from(relationsTable)
        .where(
          and(
            eq(relationsTable.bankId, bankId),
            sql`relation_type IS NOT NULL`,
          ),
        )
        .groupBy(relationsTable.relationType)
        .orderBy(desc(count())),
      db
        .select({ total: count() })
        .from(relationsTable)
        .where(eq(relationsTable.bankId, bankId)),
      memoryTotal(db, bankId),
      db.execute(sql`
        SELECT count(*) AS total FROM (
          SELECT src_network AS network, src_memory_id AS memory_id
          FROM memory_links
          WHERE bank_id = ${bankId}
          UNION
          SELECT dst_network, dst_memory_id
          FROM memory_links
          WHERE bank_id = ${bankId}
        ) endpoints
      `) as unknown as { total: number }[],
    ]);

  const unitFamilyCounts = new Map<string, number>();
  for (const row of unitRows) {
    unitFamilyCounts.set(row.family, Number(row.total));
  }
  const byFamily: LinkFamilyCount[] = LINK_FAMILIES.map(
    (family: LinkFamily) => ({
      family,
      count: unitFamilyCounts.get(family) ?? 0,
    }),
  );
  const entityFamilyCounts = new Map<string, number>();
  for (const row of entityFamilyRows) {
    if (row.family === null) continue;
    entityFamilyCounts.set(row.family, Number(row.total));
  }
  const entityByFamily: LinkFamilyCount[] = LINK_FAMILIES.map(
    (family: LinkFamily) => ({
      family,
      count: entityFamilyCounts.get(family) ?? 0,
    }),
  );

  const typeCounts: RelationTypeCount[] = [];
  for (const row of typeRows) {
    const type: string | null = row.type;
    if (type === null || !isRelationType(type)) continue;
    typeCounts.push({ type, count: Number(row.total) });
  }

  const unitLinkTotal = unitRows.reduce(
    (sum: number, row: { total: number }) => sum + Number(row.total),
    0,
  );
  const entityLinkTotal = Number(entityTotalRow[0]?.total ?? 0);

  const familySum = byFamily.reduce(
    (sum: number, item: LinkFamilyCount) => sum + item.count,
    0,
  );
  if (familySum !== unitLinkTotal) {
    logger.warn(
      `链接层：记忆级族计数对账不平（库 ${bankId}）——` +
        `byFamily 合计 ${familySum} ≠ unitLinkTotal ${unitLinkTotal}`,
    );
  }
  const entityFamilySum = entityByFamily.reduce(
    (sum: number, item: LinkFamilyCount) => sum + item.count,
    0,
  );
  const classifiedEntityTotal = entityFamilyRows.reduce(
    (sum: number, row: { total: number }) => sum + Number(row.total),
    0,
  );
  if (entityFamilySum !== classifiedEntityTotal) {
    logger.warn(
      `链接层：实体级族计数对账不平（库 ${bankId}）——` +
        `entityByFamily 合计 ${entityFamilySum} ≠ 已归类实体关系 ${classifiedEntityTotal}`,
    );
  }

  const classifiedTotal = typeCounts.reduce(
    (sum: number, item: RelationTypeCount) => sum + item.count,
    0,
  );
  const linkedMemories = Number(linkedEndpoints[0]?.total ?? 0);
  const density = densityPair(unitLinkTotal, entityLinkTotal, total);
  const coverage = round1((linkedMemories / Math.max(total, 1)) * 100);
  const coverageWarning: LinkCoverageWarning | undefined =
    total > 0 && coverage < LINK_COVERAGE_WARN_THRESHOLD
      ? {
          coverage,
          memoryTotal: total,
          linkedMemories,
          action: '覆盖率不足：执行 link-build 回填存量，或在库档案打开「增量建边」让新写入即时建边',
        }
      : undefined;

  return {
    bankId,
    byFamily,
    entityByFamily,
    types: typeCounts,
    unclassifiedRelations: Math.max(entityLinkTotal - classifiedTotal, 0),
    entityLinkTotal,
    unitLinkTotal,
    memoryTotal: total,
    densityUnitLinks: density.densityUnitLinks,
    densityAllLinks: density.densityAllLinks,
    linkedMemories,
    coverage,
    coverageWarning,
    densityPerMemory: density.densityUnitLinks,
  };
}

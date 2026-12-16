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
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import {
  consolidationRuns,
  invalidatedMemoryUnits,
} from '@server/database/schema';
import type {
  ArchivedLinkDescriptor,
  ConsolidationRun,
  InvalidatedMemoryUnit,
  PageResult,
  RestoreInvalidatedResult,
} from '@shared/api.interface';
import {
  rebuildArchivedLinks,
  reinsertArchivedRow,
} from '../memory/memory-archive.shared';
import { toIso, toIsoOrNull } from './serialize.util';

@Injectable()
export class ConsolidationViewService {
  private readonly logger = new Logger(ConsolidationViewService.name);
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  async listInvalidated(
    bankId: string,
    page: number,
    pageSize: number,
  ): Promise<PageResult<InvalidatedMemoryUnit>> {
    const where = and(eq(invalidatedMemoryUnits.bankId, bankId));
    const countRows = await this.db
      .select({ count: count() })
      .from(invalidatedMemoryUnits)
      .where(where);
    const total = countRows[0]?.count ?? 0;
    const rows = await this.db
      .select()
      .from(invalidatedMemoryUnits)
      .where(where)
      .orderBy(desc(invalidatedMemoryUnits.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const items: InvalidatedMemoryUnit[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      sourceTable: row.sourceTable,
      sourceId: row.sourceId,
      content: row.content,
      reason: row.reason,
      detail: row.detail,
      causalLinks: Array.isArray(row.causalLinks)
        ? (row.causalLinks as ArchivedLinkDescriptor[])
        : [],
      restorable: row.preimage !== null && row.restoredAt === null,
      restoredAt: toIsoOrNull(row.restoredAt),
      createdAt: toIso(row.createdAt),
    }));
    return { items, total, page, pageSize };
  }

  /** v1.23.0 还原：按 preimage 重插原行 + 按描述符重建边（端点缺失丢弃计数） */
  async restore(id: string): Promise<RestoreInvalidatedResult> {
    const rows = await this.db
      .select()
      .from(invalidatedMemoryUnits)
      .where(eq(invalidatedMemoryUnits.id, id));
    const unit = rows[0];
    if (unit === undefined) throw new NotFoundException('存档记录不存在');
    if (unit.restoredAt !== null) {
      throw new ConflictException('该存档已还原过，不可重复还原');
    }
    if (unit.preimage === null || typeof unit.preimage !== 'object') {
      throw new BadRequestException(
        '该存档无原行快照（旧版本存档），无法还原',
      );
    }
    await this.db.transaction(async (tx): Promise<void> => {
      const claimed = await tx
        .update(invalidatedMemoryUnits)
        .set({ restoredAt: new Date() })
        .where(
          and(
            eq(invalidatedMemoryUnits.id, id),
            isNull(invalidatedMemoryUnits.restoredAt),
          ),
        )
        .returning({ id: invalidatedMemoryUnits.id });
      if (claimed.length === 0) {
        throw new ConflictException('该存档已还原过，不可重复还原');
      }
      await reinsertArchivedRow(tx, unit);
    });
    // 重建失败不影响还原本身：只记 error，边数计 0
    try {
      const rebuilt = await rebuildArchivedLinks(this.db, unit);
      return { restoredId: unit.sourceId, ...rebuilt };
    } catch (error) {
      this.logger.error(
        `还原后因果边重建失败（存档 ${id}，记忆 ${unit.sourceId}）：${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      return { restoredId: unit.sourceId, rebuiltLinks: 0, droppedLinks: 0 };
    }
  }

  async listRuns(
    bankId: string,
    page: number,
    pageSize: number,
  ): Promise<PageResult<ConsolidationRun>> {
    const where = and(eq(consolidationRuns.bankId, bankId));
    const countRows = await this.db
      .select({ count: count() })
      .from(consolidationRuns)
      .where(where);
    const total = countRows[0]?.count ?? 0;
    const rows = await this.db
      .select()
      .from(consolidationRuns)
      .where(where)
      .orderBy(desc(consolidationRuns.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const items: ConsolidationRun[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      candidates: row.candidates,
      merged: row.merged,
      invalidated: row.invalidated,
      detail: row.detail,
      createdAt: toIso(row.createdAt),
    }));
    return { items, total, page, pageSize };
  }
}

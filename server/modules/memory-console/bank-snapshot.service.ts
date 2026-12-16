import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { desc, eq, getTableColumns, getTableName, sql } from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import * as schemaTables from '@server/database/schema';
import type {
  BankExportResponse,
  BankSnapshotRecord,
  ClearBankResult,
  RestoreBankSnapshotResult,
} from '@shared/api.interface';
import { deleteBankCascade } from '../memory/bank-cascade.shared';
import { BankImportService } from '../memory/bank-import.service';
import { ExportService } from './export.service';

/** 列表只回元数据：payload 是整库大 JSON，传到前端等于二次导出 */
const SNAPSHOT_LIST_LIMIT = 20;
/** 库名 varchar(100) */
const BANK_NAME_MAX = 100;
/**
 * 清空/删除时不动的表：库行本身（清空要保留库）、挂载该库的智能体、
 * 智能体凭证与调用日志（属接入侧数据不是记忆数据）、快照（故意无外键，删库后仍可恢复）
 */
const KEPT_TABLES = new Set([
  'banks',
  'agents',
  'api_keys',
  'api_call_logs',
  'bank_snapshots',
]);

interface BankDataTable {
  /** drizzle 表对象，仅用于拼 SQL 标识符 */
  table: PgTable;
  name: string;
  /** 该表外键指向的其它表（决定删除顺序） */
  references: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 子表先删：被其它待删表外键引用的表排到后面（content_refs / skill_cards 属此类） */
function orderForDelete(tables: BankDataTable[]): BankDataTable[] {
  const remaining: BankDataTable[] = [...tables];
  const ordered: BankDataTable[] = [];
  while (remaining.length > 0) {
    const referencedByRemaining = (candidate: BankDataTable): boolean =>
      remaining.some(
        (other: BankDataTable) =>
          other.name !== candidate.name &&
          other.references.includes(candidate.name),
      );
    const index: number = remaining.findIndex(
      (candidate: BankDataTable) => !referencedByRemaining(candidate),
    );
    const [next] = remaining.splice(index < 0 ? 0 : index, 1);
    if (next === undefined) break;
    ordered.push(next);
  }
  return ordered;
}

/** schema 导出里不止表（还有工具函数与自定义类型），非表导出直接跳过 */
function readTableConfig(
  value: object,
): ReturnType<typeof getTableConfig> | null {
  try {
    return getTableConfig(value as PgTable);
  } catch {
    return null;
  }
}

/**
 * 库内业务表清单从 schema 派生（凡含 bank_id 列的表），删除顺序按外键依赖推导。
 * 不在这里另写一份表名清单：删什么由 schema 决定，口径与
 * `bank-cascade.shared.ts` 的级联删除保持一致。
 */
function bankDataTables(): BankDataTable[] {
  const tables: BankDataTable[] = [];
  const seen = new Set<string>();
  for (const value of Object.values(schemaTables)) {
    if (value === null || typeof value !== 'object') continue;
    const config = readTableConfig(value);
    if (config === null) continue;
    if (seen.has(config.name) || KEPT_TABLES.has(config.name)) continue;
    const table = value as PgTable;
    const hasBankId: boolean = Object.values(getTableColumns(table)).some(
      (column) => column.name === 'bank_id',
    );
    if (!hasBankId) continue;
    seen.add(config.name);
    const references: string[] = config.foreignKeys.map((fk) =>
      getTableName(fk.reference().foreignTable),
    );
    tables.push({ table, name: config.name, references });
  }
  return orderForDelete(tables);
}

/** postgres.js 的 DELETE 结果把影响行数放在 count 上（无 RETURNING 时行数组为空） */
function affectedRows(result: unknown): number {
  if (isRecord(result) && typeof result.count === 'number') return result.count;
  if (Array.isArray(result)) return result.length;
  return 0;
}

function countOf(result: unknown): number {
  if (!Array.isArray(result)) return 0;
  const first: unknown = result[0];
  if (!isRecord(first)) return 0;
  const value: unknown = first.n;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function toCountRecord(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(value)) return out;
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === 'number' && Number.isFinite(count)) out[key] = count;
  }
  return out;
}

@Injectable()
export class BankSnapshotService {
  private readonly logger = new Logger(BankSnapshotService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly exportService: ExportService,
    private readonly bankImportService: BankImportService,
  ) {}

  /** 落一份整库快照：载荷复用整库导出，计数只留各段条数便于列表展示 */
  async snapshot(bankId: string, reason: string): Promise<BankSnapshotRecord> {
    const payload: BankExportResponse =
      await this.exportService.buildExport(bankId);
    const counts: Record<string, number> = {
      worldFacts: payload.counts.worldFacts,
      experiences: payload.counts.experiences,
      observations: payload.counts.observations,
      mentalModels: payload.counts.mentalModels,
      skillCards: payload.counts.skillCards,
      entities: payload.counts.entities,
      relations: payload.counts.relations,
    };
    const rows = await this.db
      .insert(schemaTables.bankSnapshots)
      .values({
        bankId,
        reason: reason.slice(0, 32),
        counts,
        payload,
      })
      .returning();
    const row = rows[0];
    if (row === undefined) {
      throw new BadRequestException('快照写入失败');
    }
    this.logger.log(
      `bank.snapshot.created bank=${bankId} snapshot=${row.id} reason=${row.reason} counts=${JSON.stringify(counts)}`,
    );
    return this.toRecord(row);
  }

  /** 最近 20 条元数据（不含 payload） */
  async list(bankId: string): Promise<BankSnapshotRecord[]> {
    const rows = await this.db
      .select({
        id: schemaTables.bankSnapshots.id,
        bankId: schemaTables.bankSnapshots.bankId,
        reason: schemaTables.bankSnapshots.reason,
        counts: schemaTables.bankSnapshots.counts,
        createdAt: schemaTables.bankSnapshots.createdAt,
        restoredBankId: schemaTables.bankSnapshots.restoredBankId,
      })
      .from(schemaTables.bankSnapshots)
      .where(eq(schemaTables.bankSnapshots.bankId, bankId))
      .orderBy(desc(schemaTables.bankSnapshots.createdAt))
      .limit(SNAPSHOT_LIST_LIMIT);
    return rows.map((row) => this.toRecord(row));
  }

  /**
   * 清空库内记忆：先落快照（事务外，导出读的是删前数据），
   * 再单事务删业务表；库行、智能体、凭证、日志保留。
   */
  async clear(bankId: string): Promise<ClearBankResult> {
    const snapshot: BankSnapshotRecord = await this.snapshot(bankId, 'clear');
    const deleted: Record<string, number> = await this.db.transaction(
      async (tx) => {
        const counts: Record<string, number> = {};
        for (const entry of bankDataTables()) {
          const result: unknown = await tx.execute(
            sql`delete from ${entry.table} where bank_id = ${bankId}`,
          );
          counts[entry.name] = affectedRows(result);
        }
        return counts;
      },
    );
    this.logger.log(
      `bank.cleared bank=${bankId} snapshot=${snapshot.id} deleted=${JSON.stringify(deleted)} total=${this.totalOf(deleted)}`,
    );
    return { snapshotId: snapshot.id, deleted };
  }

  /** 按快照恢复为新库：导入会重建 id 与库内引用，成功后回填 restored_bank_id */
  async restore(snapshotId: string): Promise<RestoreBankSnapshotResult> {
    const rows = await this.db
      .select()
      .from(schemaTables.bankSnapshots)
      .where(eq(schemaTables.bankSnapshots.id, snapshotId));
    const row = rows[0];
    if (row === undefined) {
      throw new NotFoundException('快照不存在');
    }
    if (row.restoredBankId !== null) {
      throw new ConflictException(
        `该快照已恢复过（新库 ${row.restoredBankId}），请勿重复恢复`,
      );
    }
    const data: BankExportResponse = this.toExportPayload(row.payload);
    const desired: string = `${data.bank.name.trim() || '记忆库'}（快照恢复）`;
    const name: string = await this.resolveRestoreName(desired);
    const result = await this.bankImportService.importBank({ name, data });
    await this.db
      .update(schemaTables.bankSnapshots)
      .set({ restoredBankId: result.bank.id })
      .where(eq(schemaTables.bankSnapshots.id, snapshotId));
    const imported: number = Object.values(result.imported).reduce(
      (sum: number, count: number) => sum + count,
      0,
    );
    this.logger.log(
      `bank.snapshot.restored snapshot=${snapshotId} bank=${result.bank.id} name=${name} imported=${imported}`,
    );
    return {
      bankId: result.bank.id,
      bankName: result.bank.name,
      imported,
    };
  }

  /** 删除库：确认名必须与库名逐字一致，先落快照再走既有级联删除单点 */
  async deleteBank(
    bankId: string,
    confirmName: string,
  ): Promise<{ snapshotId: string; deleted: Record<string, number> }> {
    const rows = await this.db
      .select({ id: schemaTables.banks.id, name: schemaTables.banks.name })
      .from(schemaTables.banks)
      .where(eq(schemaTables.banks.id, bankId));
    const bank = rows[0];
    if (bank === undefined) {
      throw new NotFoundException('记忆库不存在');
    }
    if (bank.name !== confirmName) {
      throw new BadRequestException('确认名称与记忆库名称不一致，请原样输入库名');
    }
    const snapshot: BankSnapshotRecord = await this.snapshot(bankId, 'delete');
    const deleted: Record<string, number> = await this.countBankRows(bankId);
    await deleteBankCascade(this.db, bankId);
    this.logger.log(
      `bank.deleted bank=${bankId} name=${bank.name} snapshot=${snapshot.id} deleted=${JSON.stringify(deleted)} total=${this.totalOf(deleted)}`,
    );
    return { snapshotId: snapshot.id, deleted };
  }

  /** 删除前按表点行数（级联删除单点自身不返回计数） */
  private async countBankRows(
    bankId: string,
  ): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const entry of bankDataTables()) {
      const result: unknown = await this.db.execute(
        sql`select count(*)::int as n from ${entry.table} where bank_id = ${bankId}`,
      );
      counts[entry.name] = countOf(result);
    }
    return counts;
  }

  private totalOf(counts: Record<string, number>): number {
    return Object.values(counts).reduce((sum: number, n: number) => sum + n, 0);
  }

  /** 快照载荷缺段直接 400（缺 networks 的载荷导入等于把库恢复成空壳） */
  private toExportPayload(payload: unknown): BankExportResponse {
    if (payload === null || typeof payload !== 'object') {
      throw new BadRequestException('快照载荷不是有效的导出 JSON，无法恢复');
    }
    const data: BankExportResponse = payload as BankExportResponse;
    if (!isRecord(data.bank)) {
      throw new BadRequestException('快照载荷缺少 bank 段，无法恢复');
    }
    if (!isRecord(data.networks)) {
      throw new BadRequestException('快照载荷缺少 networks 段，无法恢复');
    }
    // 段结构已校验，字段级合法性由 BankImportService 逐段把关
    return data;
  }

  private async resolveRestoreName(desired: string): Promise<string> {
    const name: string = desired.slice(0, BANK_NAME_MAX);
    const rows = await this.db
      .select({ id: schemaTables.banks.id })
      .from(schemaTables.banks)
      .where(eq(schemaTables.banks.name, name));
    if (rows.length > 0) {
      throw new ConflictException(
        `已存在同名记忆库「${name}」，请先改名后再用该快照恢复`,
      );
    }
    return name;
  }

  private toRecord(row: {
    id: string;
    bankId: string;
    reason: string;
    counts: unknown;
    createdAt: Date;
    restoredBankId: string | null;
  }): BankSnapshotRecord {
    return {
      id: row.id,
      bankId: row.bankId,
      reason: row.reason,
      counts: toCountRecord(row.counts),
      createdAt: row.createdAt.toISOString(),
      restoredBankId: row.restoredBankId,
    };
  }
}

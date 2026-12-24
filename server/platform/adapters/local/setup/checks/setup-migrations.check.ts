import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { readBoolEnv } from '@server/common/utils/env';
import { asRecords } from '../../migrate/migrate.db';
import { listBackups, type BackupFile } from '../../migrate/migrate.backup';
import {
  loadMigrationFiles,
  type MigrationFile,
} from '../../migrate/migrate.files';
import {
  decideBootstrap,
  pendingMigrations,
  unknownAppliedVersions,
} from '../../migrate/migrate.plan';
import {
  checksumMismatches,
  type AppliedMigrationRow,
} from '../../migrate/migrate.runner';
import {
  statusOfFindings,
  type SetupFinding,
  type SetupGroupResult,
} from '../setup.types';

/**
 * 第 12 组：数据库升级（自部署专属，v1.67.0）。
 *
 * 这一组回答四个运维真正会问的问题：
 * 1. 现在库停在哪一版？→ 已应用数量与最大版本；
 * 2. 有没有该升没升的？→ 待应用清单（`重启 app 会自动应用`）；
 * 3. 上次升级是不是炸了？→ 最近失败记录（红，并给 `retry-migrations`）；
 * 4. 升级前有没有快照？→ 最近备份时间（有数据却没备份 → 黄）。
 *
 * 只读：不建表、不改版本、不跑迁移。真正执行在启动流程与 `retry-migrations` 动作里。
 */

export interface MigrationCheckOptions {
  migrationsDir: string;
  backupDir: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toAppliedRows(rows: Record<string, unknown>[]): AppliedMigrationRow[] {
  return rows.map((row: Record<string, unknown>) => ({
    version: String(row.version ?? ''),
    slug: String(row.slug ?? ''),
    checksum: String(row.checksum ?? ''),
    appliedAt:
      row.applied_at instanceof Date
        ? row.applied_at.toISOString()
        : String(row.applied_at ?? ''),
    durationMs: Number(row.duration_ms ?? 0),
  }));
}

function isoTimestamp(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return null;
}

/** 失败记录的时间列：v1.67.1 是 last_attempt_at，v1.67.0 旧表是 failed_at */
function attemptTimeOf(row: Record<string, unknown>): number {
  const raw: unknown = row.last_attempt_at ?? row.failed_at;
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === 'string') {
    const parsed: number = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

/**
 * 只认未解决的失败（v1.67.1）。
 *
 * 客户改好迁移、重跑成功后若还留一盏红灯，运维就会开始无视这组。
 * `SELECT *` 不指定列：v1.67.0 旧表没有 `resolved_at` / `attempts`，指定列会直接报错；
 * 旧表行一律视为未解决（启动迁移会先把表结构升级）。
 */
function unresolvedFailuresOf(
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  return rows
    .filter(
      (row: Record<string, unknown>) =>
        row.resolved_at === null || row.resolved_at === undefined,
    )
    .sort((left: Record<string, unknown>, right: Record<string, unknown>) =>
      attemptTimeOf(right) - attemptTimeOf(left),
    );
}

export async function collectMigrationsGroup(
  db: PostgresJsDatabase,
  options: MigrationCheckOptions,
): Promise<SetupGroupResult> {
  const probeRows: Record<string, unknown>[] = asRecords(
    await db.execute(sql`
      SELECT to_regclass('public.banks') IS NOT NULL AS business_table,
             to_regclass('public.schema_migrations') IS NOT NULL AS history_table
    `),
  );
  const businessTable: boolean = probeRows[0]?.business_table === true;
  const historyTable: boolean = probeRows[0]?.history_table === true;
  const decision = decideBootstrap({ businessTable, historyTable });
  const autoMigrate: boolean = readBoolEnv('MIGRATE_ON_BOOT', true);

  let files: MigrationFile[] = [];
  let filesError: string | null = null;
  try {
    files = await loadMigrationFiles(options.migrationsDir);
  } catch (error: unknown) {
    filesError = messageOf(error);
  }

  const appliedRows: AppliedMigrationRow[] = historyTable
    ? toAppliedRows(
        asRecords(
          await db.execute(sql`
            SELECT version, slug, checksum, applied_at, duration_ms
            FROM schema_migrations ORDER BY version
          `),
        ),
      )
    : [];

  const failureRows: Record<string, unknown>[] = historyTable
    ? asRecords(await db.execute(sql`SELECT * FROM schema_migration_failures`))
    : [];
  const unresolved: Record<string, unknown>[] = unresolvedFailuresOf(failureRows);

  const hasDataRows: Record<string, unknown>[] = businessTable
    ? asRecords(
        await db.execute(sql`SELECT EXISTS (SELECT 1 FROM banks) AS has_data`),
      )
    : [];

  const backups: BackupFile[] = await listBackups(options.backupDir);
  const latestBackup: BackupFile | undefined = backups[0];

  const findings: SetupFinding[] = [];
  const fixActions: SetupGroupResult['fixActions'] = [];

  if (filesError !== null) {
    findings.push({
      code: 'migrations_dir_unreadable',
      severity: 'fail',
      message: `迁移目录不可读：${filesError}`,
    });
  }

  if (decision === 'refuse-no-schema') {
    findings.push({
      code: 'schema_not_initialized',
      severity: 'fail',
      message:
        '库里既没有业务表也没有 schema_migrations：db 容器还没完成 initdb，' +
        '迁移不会执行（请先起 db 服务完成建库）',
    });
  }

  const failure = unresolved[0];
  if (failure !== undefined) {
    const failedVersion: string = String(failure.version ?? '');
    const failedAt: string =
      isoTimestamp(failure.last_attempt_at ?? failure.failed_at) ?? '未知时间';
    const failedError: string = String(failure.error ?? '').split('\n')[0];
    const attempts: number = Math.max(1, Number(failure.attempts ?? 1));
    findings.push({
      code: 'migration_failed',
      severity: 'fail',
      message:
        `迁移 ${failedVersion} 于 ${failedAt} 失败（第 ${attempts} 次）：${failedError}。` +
        '修复后点「重跑未应用的迁移」（或重启 app）会续跑，前面成功的版本不会重复执行',
    });
    fixActions.push('retry-migrations');
  }

  const pending: MigrationFile[] = filesError === null
    ? pendingMigrations(
        files,
        appliedRows.map((row: AppliedMigrationRow) => row.version),
      )
    : [];

  if (filesError === null && pending.length > 0) {
    const list: string = pending
      .map((file: MigrationFile) => `${file.version}-${file.slug}`)
      .join(', ');
    findings.push({
      code: 'migration_pending',
      severity: 'warn',
      message: autoMigrate
        ? `待应用 ${pending.length} 个迁移：${list}。重启 app 会自动应用（会先做一次 pg_dump 备份）`
        : `待应用 ${pending.length} 个迁移：${list}。当前 MIGRATE_ON_BOOT=false，` +
          '需要设为 true 重启，或点「重跑未应用的迁移」',
    });
  }

  if (filesError === null && decision === 'apply') {
    const mismatched: string[] = checksumMismatches(files, appliedRows);
    if (mismatched.length > 0) {
      findings.push({
        code: 'migration_checksum_changed',
        severity: 'warn',
        message:
          `已应用版本的内容被改过：${mismatched.join(', ')}。` +
          '迁移文件只增不改——改动已发布文件会让新老客户结构分叉，请新增一个版本文件',
      });
    }
    const unknown: string[] = unknownAppliedVersions(
      files,
      appliedRows.map((row: AppliedMigrationRow) => row.version),
    );
    if (unknown.length > 0) {
      findings.push({
        code: 'migration_file_missing',
        severity: 'warn',
        message: `库里有已应用版本但目录里找不到对应文件：${unknown.join(', ')}（历史迁移文件不应删除）`,
      });
    }
  }

  const hasData: boolean = hasDataRows[0]?.has_data === true;
  if (latestBackup === undefined && hasData) {
    findings.push({
      code: 'migration_backup_missing',
      severity: 'warn',
      message:
        '还没有任何迁移前备份。建议先跑一次 scripts/selfhost/backup.sh 留下快照，' +
        '否则结构变更失败只能整库重建',
    });
  }

  if (findings.length === 0) {
    findings.push({
      code: 'migrations_ok',
      severity: 'info',
      message:
        `已应用 ${appliedRows.length} 个迁移，无待应用版本` +
        (latestBackup !== undefined
          ? `；最近备份 ${new Date(latestBackup.modifiedAtMs).toISOString()}`
          : ''),
    });
  }

  const appliedMax: string | null =
    appliedRows.length > 0
      ? appliedRows[appliedRows.length - 1].version
      : null;

  return {
    status: statusOfFindings(findings),
    findings,
    fixActions,
    detail: {
      appliedCount: appliedRows.length,
      appliedMax,
      pendingCount: pending.length,
      pendingVersions: pending.map((file: MigrationFile) => file.version),
      autoMigrate,
      checksumMismatch: filesError === null
        ? checksumMismatches(files, appliedRows)
        : [],
      lastBackupAt:
        latestBackup !== undefined
          ? new Date(latestBackup.modifiedAtMs).toISOString()
          : null,
      lastBackupFile: latestBackup?.filePath ?? null,
      lastFailure:
        failure !== undefined
          ? {
              version: String(failure.version ?? ''),
              attempts: Math.max(1, Number(failure.attempts ?? 1)),
              failedAt: isoTimestamp(
                failure.last_attempt_at ?? failure.failed_at,
              ),
              error: String(failure.error ?? '').split('\n')[0],
            }
          : null,
      unresolvedFailures: unresolved.length,
      migrationsDir: options.migrationsDir,
      backupDir: options.backupDir,
      note:
        appliedRows.length === 0
          ? '尚无升级记录（空卷建库后首次启动会写入基线）'
          : `已应用 ${appliedRows.length} 个迁移，最新 ${appliedMax ?? '-'}`,
    },
  };
}

import {
  DEFAULT_BACKUP_KEEP,
  backupBeforeMigrate,
  type MigrationBackup,
} from './migrate.backup';
import {
  checksumOf,
  loadMigrationFiles,
  type MigrationFile,
} from './migrate.files';
import {
  baselineRows,
  decideBootstrap,
  pendingMigrations,
  type BootstrapDecision,
  type SchemaProbe,
} from './migrate.plan';
import { hasConcurrentStatement } from './migrate.sql-text';

/**
 * 增量迁移执行器（自部署专属，v1.67.0）。
 *
 * 这是「第二个版本怎么升级」的唯一路径：`deploy/db/*.sql` 只服务空卷 initdb，
 * 已有库靠这里按 `deploy/db/migrations/NNN-*.sql` 逐文件推进。
 *
 * 六条不可动摇的语义：
 * 1. **一个文件一个事务**：失败只回滚该文件，前面成功的版本保留（可续跑）；
 * 2. **失败即退出**（fail-loud）：写 `schema_migration_failures` 后抛错，由调用方
 *    `process.exit(1)`。带着半套结构对外服务，比启动失败危险得多；
 * 3. **基线不重放**：空卷 initdb 已建结构（`banks` 在、`schema_migrations` 不在）→
 *    只标记版本、不执行 SQL。老客户从 v1.66 升级上来走同一条路，天然不重放；
 * 4. **全程持 advisory lock**：多副本同时启动只有一个真正执行，另一个等锁；
 * 5. **应用前必须备份**（`BACKUP_BEFORE_MIGRATE=false` 可关，但不推荐）：
 *    备份失败即中止迁移，不允许「没快照就改结构」；
 * 6. **只增不改**：已应用版本的内容被改过时，体检能比对 checksum（runner 本身
 *    不因 checksum 变化拒绝启动——那是体检的红灯，不是启动阻断）。
 */

export type MigrationParam = string | number | boolean | null;

export interface MigrationDb {
  query(
    text: string,
    params?: readonly MigrationParam[],
  ): Promise<Record<string, unknown>[]>;
  /** 多语句脚本（无参数、简单协议） */
  script(text: string): Promise<void>;
  transaction(work: (tx: MigrationDb) => Promise<void>): Promise<void>;
  tryAdvisoryLock(key: string): Promise<boolean>;
  unlockAdvisory(key: string): Promise<void>;
}

/** 固定常量：同库所有副本必须用同一把锁。值本身无含义，改动等于让旧进程与新进程互不排斥。 */
export const MIGRATION_LOCK_KEY = '7285173410';

export const MIGRATIONS_TABLE_DDL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  slug text NOT NULL,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  duration_ms integer NOT NULL
);

-- 失败记录（v1.67.1 改为「每版本一行 + resolved_at」）：v1.67.0 是逐行追加、
-- 没有 version 唯一约束，于是客户改好迁移、重跑成功后页面永远红（4 行同一 version）。
CREATE TABLE IF NOT EXISTS schema_migration_failures (
  version text PRIMARY KEY,
  slug text NOT NULL,
  checksum text NOT NULL,
  attempts integer NOT NULL DEFAULT 1,
  first_failed_at timestamptz NOT NULL DEFAULT now(),
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  duration_ms integer NOT NULL,
  error text NOT NULL,
  resolved_at timestamptz
);

-- 旧结构（有 id 列）幂等收敛：聚合到每版本一行，attempts = 历史条数。
-- 不做物理删除业务数据，仅重整这张审计表。
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'schema_migration_failures'
      AND column_name = 'id'
  ) THEN
    DROP TABLE IF EXISTS schema_migration_failures_v2;
    CREATE TABLE schema_migration_failures_v2 (
      version text PRIMARY KEY,
      slug text NOT NULL,
      checksum text NOT NULL,
      attempts integer NOT NULL DEFAULT 1,
      first_failed_at timestamptz NOT NULL DEFAULT now(),
      last_attempt_at timestamptz NOT NULL DEFAULT now(),
      duration_ms integer NOT NULL,
      error text NOT NULL,
      resolved_at timestamptz
    );
    INSERT INTO schema_migration_failures_v2
      (version, slug, checksum, attempts, first_failed_at, last_attempt_at, duration_ms, error)
    SELECT version,
           max(slug),
           max(checksum),
           count(*)::integer,
           min(failed_at),
           max(failed_at),
           max(duration_ms),
           (array_agg(error ORDER BY failed_at DESC))[1]
    FROM schema_migration_failures
    GROUP BY version;
    DROP TABLE schema_migration_failures;
    ALTER TABLE schema_migration_failures_v2 RENAME TO schema_migration_failures;
  END IF;
END $$;
`;

export interface MigrationBackupOptions {
  enabled: boolean;
  dir: string;
  keep: number;
  databaseUrl: string;
  /** 同一待应用集合在此分钟数内已备份过则沿用（0 = 每次都备） */
  reuseMinutes: number;
}

export interface RunMigrationsInput {
  db: MigrationDb;
  dir: string;
  appVersion: string;
  /** false = 只检查并打印（MIGRATE_ON_BOOT=false），不动库 */
  runPending: boolean;
  backup: MigrationBackupOptions;
  lockTimeoutMs: number;
  log: (message: string) => void;
  warn: (message: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

export type MigrationOutcome =
  | 'baseline'
  | 'applied'
  | 'up-to-date'
  | 'checked';

export interface MigrationRunResult {
  outcome: MigrationOutcome;
  applied: string[];
  pending: string[];
  backupPath: string | null;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describe(file: MigrationFile): string {
  return `${file.version}-${file.slug}`;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export async function probeSchema(db: MigrationDb): Promise<SchemaProbe> {
  const rows: Record<string, unknown>[] = await db.query(
    `SELECT to_regclass('public.banks') IS NOT NULL AS business_table,
            to_regclass('public.schema_migrations') IS NOT NULL AS history_table`,
  );
  const row: Record<string, unknown> | undefined = rows[0];
  return {
    businessTable: row?.business_table === true,
    historyTable: row?.history_table === true,
  };
}

export async function readAppliedVersions(
  db: MigrationDb,
): Promise<string[]> {
  const rows: Record<string, unknown>[] = await db.query(
    'SELECT version FROM schema_migrations ORDER BY version',
  );
  return rows
    .map((row: Record<string, unknown>) => row.version)
    .filter((version: unknown): version is string => typeof version === 'string');
}

async function ensureHistoryTables(db: MigrationDb): Promise<void> {
  await db.script(MIGRATIONS_TABLE_DDL);
}

async function acquireLock(input: RunMigrationsInput): Promise<void> {
  const sleep = input.sleep ?? defaultSleep;
  const deadline: number = Date.now() + input.lockTimeoutMs;
  for (;;) {
    const locked: boolean = await input.db.tryAdvisoryLock(MIGRATION_LOCK_KEY);
    if (locked) return;
    if (Date.now() >= deadline) {
      throw new Error(
        `等待迁移锁超时（${input.lockTimeoutMs}ms）：另一个应用实例正在执行迁移。` +
          '请确认只有一个副本在升级，或调大 MIGRATE_LOCK_TIMEOUT_MS',
      );
    }
    await sleep(500);
  }
}

async function insertBaseline(
  db: MigrationDb,
  files: readonly MigrationFile[],
): Promise<void> {
  for (const row of baselineRows(files)) {
    await db.query(
      `INSERT INTO schema_migrations (version, slug, checksum, duration_ms)
       VALUES ($1, $2, $3, 0)
       ON CONFLICT (version) DO NOTHING`,
      [row.version, row.slug, row.checksum],
    );
  }
}

async function recordFailure(
  input: RunMigrationsInput,
  file: MigrationFile,
  durationMs: number,
  message: string,
): Promise<void> {
  try {
    // upsert（v1.67.1）：同一版本反复失败只累加 attempts、刷新 last_attempt_at，
    // 不无限追加行；再次失败视为「重新打开」，清掉 resolved_at。
    await input.db.query(
      `INSERT INTO schema_migration_failures
         (version, slug, checksum, attempts, duration_ms, error)
       VALUES ($1, $2, $3, 1, $4, $5)
       ON CONFLICT (version) DO UPDATE SET
         slug = EXCLUDED.slug,
         checksum = EXCLUDED.checksum,
         attempts = schema_migration_failures.attempts + 1,
         duration_ms = EXCLUDED.duration_ms,
         error = EXCLUDED.error,
         last_attempt_at = now(),
         resolved_at = NULL`,
      [file.version, file.slug, file.checksum, durationMs, message],
    );
  } catch (error: unknown) {
    // 记录失败不能掩盖原始失败：原始错误必须原样抛给调用方
    input.warn(
      `[migrate] 写入失败记录也失败了（${errorMessageOf(error)}），` +
        `原始错误：${message}`,
    );
  }
}

/**
 * 把历史失败记录标记为已解决（v1.67.1）。
 *
 * 只在不 resolved 上动，不做物理删除：审计要留「某版本曾失败几次、最后一次错什么」。
 * 调用时机：runner 走到任一「结构已是最新」的成功路径（baseline / applied / up-to-date）。
 * 「无待应用」也要 resolve —— 客户把迁移改对、重跑成功、库结构已前进，若还留一盏红灯，
 * 人就会开始无视这一组。
 *
 * 参数用逗号串而非数组：`MigrationDb` 端口只接受标量参数（版本号不含逗号）。
 */
async function resolveFailures(
  input: RunMigrationsInput,
): Promise<number> {
  try {
    const rows: Record<string, unknown>[] = await input.db.query(
      `UPDATE schema_migration_failures SET resolved_at = now()
       WHERE resolved_at IS NULL
       RETURNING version`,
    );
    return rows.length;
  } catch (error: unknown) {
    input.warn(
      `[migrate] 清理历史失败记录失败（不影响本次升级）：${errorMessageOf(error)}`,
    );
    return 0;
  }
}

/**
 * 事务内不能跑 CONCURRENTLY：预检拦在应用之前，别让它跑到一半才报 25001。
 *
 * 匹配对象是**剥掉注释与字符串字面量后的语句骨架**（migrate.sql-text.ts）：
 * v1.82.0 直接扫整份文件，把注释里的「不使用 CONCURRENTLY」也当成语句，
 * 于是 001 迁移让所有升级中的部署启动即崩（容器实测 Exited 1）。
 */
function assertRunnableInTransaction(file: MigrationFile): void {
  if (hasConcurrentStatement(file.content)) {
    throw new Error(
      `[migrate] ${file.fileName} 含 CONCURRENTLY：迁移在事务内执行，` +
        'CREATE INDEX CONCURRENTLY 无法在事务块内运行。' +
        '请改为普通 CREATE INDEX（小表），或把该步骤拆成发布后人工执行并在版本说明里写清',
    );
  }
}

async function applyOne(
  input: RunMigrationsInput,
  file: MigrationFile,
): Promise<void> {
  const startedAt: number = Date.now();
  try {
    await input.db.transaction(async (tx: MigrationDb): Promise<void> => {
      await tx.script(file.content);
      await tx.query(
        `INSERT INTO schema_migrations (version, slug, checksum, duration_ms)
         VALUES ($1, $2, $3, $4)`,
        [file.version, file.slug, file.checksum, Date.now() - startedAt],
      );
    });
  } catch (error: unknown) {
    const durationMs: number = Date.now() - startedAt;
    const message: string = errorMessageOf(error);
    await recordFailure(input, file, durationMs, message);
    throw new Error(
      `[migrate] ${file.fileName} 应用失败，已回滚该文件并写入失败记录：` +
        `${message}（文件：${file.filePath}）`,
    );
  }
  input.log(
    `[migrate] 应用 ${file.fileName} 完成（${Date.now() - startedAt}ms）`,
  );
}

export async function runMigrations(
  input: RunMigrationsInput,
): Promise<MigrationRunResult> {
  const files: MigrationFile[] = await loadMigrationFiles(input.dir);
  await acquireLock(input);
  try {
    const probe: SchemaProbe = await probeSchema(input.db);
    const decision: BootstrapDecision = decideBootstrap(probe);
    if (decision === 'refuse-no-schema') {
      throw new Error(
        '数据库里既没有业务表也没有 schema_migrations：db 容器还没完成 initdb。' +
          '请先让 db 服务启动完成（首次启动会按 LLM_EMBED_DIMS 渲染并回放 deploy/db/*.sql），再重启 app',
      );
    }

    const appliedVersions: string[] =
      probe.historyTable ? await readAppliedVersions(input.db) : [];
    const pending: MigrationFile[] = pendingMigrations(files, appliedVersions);

    if (!input.runPending) {
      input.log(
        pending.length === 0
          ? `[migrate] 检查：无待应用版本（已应用 ${appliedVersions.length} 个）`
          : `[migrate] 检查：待应用 ${pending.length} 个，MIGRATE_ON_BOOT=false 本次不动库：` +
              pending.map((file: MigrationFile) => describe(file)).join(', '),
      );
      return {
        outcome: 'checked',
        applied: [],
        pending: pending.map((file: MigrationFile) => file.version),
        backupPath: null,
      };
    }

    await ensureHistoryTables(input.db);

    if (decision === 'baseline') {
      await insertBaseline(input.db, files);
      input.log(
        `[migrate] 基线：已标记 ${files.length} 个版本为已应用（空卷 initdb 建的库）`,
      );
      const resolved: number = await resolveFailures(input);
      if (resolved > 0) {
        input.log(`[migrate] 已标记 ${resolved} 条历史失败记录为已解决`);
      }
      return { outcome: 'baseline', applied: [], pending: [], backupPath: null };
    }

    if (pending.length === 0) {
      input.log(`[migrate] 无待应用版本（已应用 ${appliedVersions.length} 个）`);
      const resolved: number = await resolveFailures(input);
      if (resolved > 0) {
        input.log(`[migrate] 已标记 ${resolved} 条历史失败记录为已解决`);
      }
      return { outcome: 'up-to-date', applied: [], pending: [], backupPath: null };
    }

    input.log(
      `[migrate] 待应用 ${pending.length} 个：` +
        pending.map((file: MigrationFile) => describe(file)).join(', '),
    );
    for (const file of pending) assertRunnableInTransaction(file);

    let backupPath: string | null = null;
    const backupOptions: MigrationBackupOptions = input.backup;
    if (backupOptions.enabled) {
      const backup: MigrationBackup = await backupBeforeMigrate({
        databaseUrl: backupOptions.databaseUrl,
        appVersion: input.appVersion,
        dir: backupOptions.dir,
        keep:
          backupOptions.keep > 0 ? backupOptions.keep : DEFAULT_BACKUP_KEEP,
        fingerprint: pendingFingerprintOf(pending),
        reuseMinutes: backupOptions.reuseMinutes,
      });
      backupPath = backup.file.filePath;
      if (backup.reused) {
        input.log(
          `[migrate] 迁移前备份沿用：${backup.file.filePath}` +
            `（${backupOptions.reuseMinutes} 分钟内同一待应用集合已备份过，库未变）`,
        );
      } else {
        input.log(
          `[migrate] 迁移前备份：${backup.file.filePath}` +
            `（${Math.round(backup.file.bytes / 1024)}KB）`,
        );
      }
    } else {
      input.warn(
        '[migrate] 迁移前备份已关闭（BACKUP_BEFORE_MIGRATE=false）：本次升级没有可回滚快照',
      );
    }

    const applied: string[] = [];
    for (const file of pending) {
      await applyOne(input, file);
      applied.push(file.version);
    }
    input.log(`[migrate] 全部完成：应用 ${applied.length} 个迁移`);
    const resolved: number = await resolveFailures(input);
    if (resolved > 0) {
      input.log(
        `[migrate] 已标记 ${resolved} 条历史失败记录为已解决（结构已前进）`,
      );
    }
    return {
      outcome: 'applied',
      applied,
      pending: pending.map((file: MigrationFile) => file.version),
      backupPath,
    };
  } finally {
    try {
      await input.db.unlockAdvisory(MIGRATION_LOCK_KEY);
    } catch {
      // 连接已断时解锁会失败：锁随连接释放，不需要在这里制造第二个错误
    }
  }
}

/** 待应用集合指纹：版本 + checksum，同集合的重试沿用同一份备份（v1.67.1） */
export function pendingFingerprintOf(
  pending: readonly MigrationFile[],
): string {
  const seed: string = pending
    .map((file: MigrationFile) => `${file.version}:${file.checksum}`)
    .join('|');
  return checksumOf(seed).slice(0, 8);
}

/** 体检用：已应用版本 + checksum 对照（只增不改的检测面） */
export interface AppliedMigrationRow {
  version: string;
  slug: string;
  checksum: string;
  appliedAt: string;
  durationMs: number;
}

export async function readAppliedRows(
  db: MigrationDb,
): Promise<AppliedMigrationRow[]> {
  const rows: Record<string, unknown>[] = await db.query(
    `SELECT version, slug, checksum, applied_at, duration_ms
     FROM schema_migrations ORDER BY version`,
  );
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

/** 体检用：checksum 对不上的版本（文件被改过 = 违反「只增不改」） */
export function checksumMismatches(
  files: readonly MigrationFile[],
  applied: readonly AppliedMigrationRow[],
): string[] {
  const byVersion = new Map<string, string>(
    files.map((file: MigrationFile) => [file.version, file.checksum]),
  );
  const appliedMap = new Map<string, string>(
    applied.map((row: AppliedMigrationRow) => [row.version, row.checksum]),
  );
  const mismatched: string[] = [];
  for (const [version, current] of byVersion) {
    const recorded: string | undefined = appliedMap.get(version);
    if (recorded !== undefined && recorded !== current) mismatched.push(version);
  }
  return mismatched;
}

/** 单测入口：不读盘的 checksum 计算，避免测试去造临时文件 */
export { checksumOf };

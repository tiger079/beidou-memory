import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { mkdir, readdir, stat, unlink } from 'fs/promises';
import { basename, join, resolve } from 'path';

/**
 * 迁移前自动备份（自部署专属，v1.67.0）。
 *
 * 为什么是 `pg_dump -Fc`：升级失败要能整库回滚。应用层导出（`/api/memory/export`）
 * 只覆盖业务语义，不含索引/触发器/扩展，恢复不出一个能跑的库。
 *
 * 三条硬边界：
 * - **备份失败即中止迁移**（不是 warn）：没有快照的自动改结构，是把客户逼到
 *   「要么删库要么手工 psql」的老路上；
 * - `pg_dump` 主版本必须 >= 服务端主版本（PG 只保证向下兼容），版本不足在这里
 *   就报清楚，别等它吐一句 server version mismatch；
 * - 只保留最近 N 份（缺省 5），删除只删本目录内 `pre-migrate-*.dump`，
 *   不碰运维自己放进来的其它 dump。
 */

export const DEFAULT_BACKUP_KEEP = 5;
export const BACKUP_FILE_PREFIX = 'pre-migrate-';

export interface BackupFile {
  filePath: string;
  fileName: string;
  bytes: number;
  modifiedAtMs: number;
}

export interface BackupRequest {
  /** `postgres://user:pass@host:port/db`；也是宿主机 pg_dump 的唯一连接来源 */
  databaseUrl: string;
  appVersion: string;
  dir: string;
  keep: number;
  /** 待应用集合指纹（v1.67.1）：同一集合在 reuseMinutes 内已备份过就沿用 */
  fingerprint?: string;
  reuseMinutes?: number;
}

export interface MigrationBackup {
  file: BackupFile;
  /** true = 没真跑 pg_dump，沿用 N 分钟内同一待应用集合的已有快照 */
  reused: boolean;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 备份目录：`MIGRATE_BACKUP_DIR` 优先，否则 `<config>/backups`（compose 已把 config 挂成持久卷） */
export function resolveBackupDir(configDir: string): string {
  const override: string = (process.env.MIGRATE_BACKUP_DIR ?? '').trim();
  return override.length > 0 ? resolve(override) : join(configDir, 'backups');
}

/** 连接串 → libpq 环境变量。pg_dump 不认 URL，只认 PGHOST/PGUSER/… */
export function pgEnvFromUrl(databaseUrl: string): Record<string, string> {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch (error: unknown) {
    throw new Error(
      `DATABASE_URL 不是合法的连接串（${errorMessageOf(error)}），无法执行迁移前备份`,
    );
  }
  const database: string = parsed.pathname.replace(/^\//, '');
  const env: Record<string, string> = {
    PGHOST: parsed.hostname,
    PGPORT: parsed.port.length > 0 ? parsed.port : '5432',
    PGUSER: decodeURIComponent(parsed.username),
    PGDATABASE: database,
  };
  if (parsed.password.length > 0) {
    env.PGPASSWORD = decodeURIComponent(parsed.password);
  }
  const sslmode: string | null = parsed.searchParams.get('sslmode');
  if (sslmode !== null) env.PGSSLMODE = sslmode;
  return env;
}

function timestampOf(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** 只认本模块产出的文件名，避免误删运维的其它 dump */
export function isMigrationBackupName(fileName: string): boolean {
  return fileName.startsWith(BACKUP_FILE_PREFIX) && fileName.endsWith('.dump');
}

export async function listBackups(dir: string): Promise<BackupFile[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const files: BackupFile[] = [];
  for (const fileName of names) {
    if (!isMigrationBackupName(fileName)) continue;
    const filePath: string = join(dir, fileName);
    try {
      const info = await stat(filePath);
      files.push({
        filePath,
        fileName,
        bytes: info.size,
        modifiedAtMs: info.mtimeMs,
      });
    } catch {
      // 竞态删除：跳过即可，不影响「取最新一份」的语义
    }
  }
  return files.sort(
    (left: BackupFile, right: BackupFile) => right.modifiedAtMs - left.modifiedAtMs,
  );
}

export async function pruneBackups(
  dir: string,
  keep: number,
): Promise<string[]> {
  const keepCount: number = keep > 0 ? keep : DEFAULT_BACKUP_KEEP;
  const backups: BackupFile[] = await listBackups(dir);
  const removed: string[] = [];
  for (const backup of backups.slice(keepCount)) {
    try {
      await unlink(backup.filePath);
      removed.push(backup.filePath);
    } catch {
      // 删除失败只影响磁盘占用，不该让已经成功的备份变成失败
    }
  }
  return removed;
}

function runPgDump(filePath: string, env: Record<string, string>): Promise<void> {
  return new Promise<void>((resolvePromise, reject) => {
    const child = spawn(
      'pg_dump',
      ['-Fc', '--no-owner', '--no-acl', '-f', filePath],
      { env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      const hint: string =
        error.code === 'ENOENT'
          ? '容器内没有 pg_dump：镜像需含 postgresql-client（主版本 >= 服务端），' +
            '或先临时关闭 BACKUP_BEFORE_MIGRATE'
          : error.message;
      reject(new Error(`pg_dump 无法启动：${hint}`));
    });
    child.on('close', (code: number | null) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      const tail: string = stderr.trim().split('\n').slice(-3).join(' | ');
      reject(new Error(`pg_dump 失败（exit ${String(code)}）：${tail}`));
    });
  });
}

const DEFAULT_REUSE_MINUTES = 10;

function fingerprintSuffixOf(request: BackupRequest): string {
  const fingerprint: string = (request.fingerprint ?? '').trim();
  return fingerprint.length > 0 ? `-${fingerprint.slice(0, 8)}` : '';
}

/**
 * 失败重试期间容器按 restart 策略反复启动，每次都在应用前全库 dump —— 但单文件事务
 * 回滚后库一点没变，这些备份彼此等价（客户实测 5 份 dump 都在同一分钟）。
 * 同一「待应用集合」的指纹在 reuseMinutes 内已备份过就沿用，日志会写清沿用了哪份。
 */
async function reuseExisting(
  request: BackupRequest,
): Promise<BackupFile | null> {
  const fingerprint: string = (request.fingerprint ?? '').trim();
  if (fingerprint.length === 0) return null;
  const minutes: number = request.reuseMinutes ?? DEFAULT_REUSE_MINUTES;
  if (minutes <= 0) return null;
  const suffix = `-${fingerprint.slice(0, 8)}.dump`;
  const windowMs: number = minutes * 60_000;
  const candidates: BackupFile[] = await listBackups(request.dir);
  const fresh: BackupFile | undefined = candidates.find(
    (item: BackupFile) =>
      item.fileName.endsWith(suffix) &&
      Date.now() - item.modifiedAtMs <= windowMs,
  );
  return fresh ?? null;
}

export async function backupBeforeMigrate(
  request: BackupRequest,
): Promise<MigrationBackup> {
  if (request.databaseUrl.trim().length === 0) {
    throw new Error(
      '缺少 DATABASE_URL，无法执行迁移前备份；请设置 DATABASE_URL 或关闭 BACKUP_BEFORE_MIGRATE',
    );
  }
  await mkdir(request.dir, { recursive: true });

  const reusable: BackupFile | null = await reuseExisting(request);
  if (reusable !== null) return { file: reusable, reused: true };

  const base = `${BACKUP_FILE_PREFIX}${request.appVersion}-${timestampOf(new Date())}${fingerprintSuffixOf(request)}`;
  let filePath: string = join(request.dir, `${base}.dump`);
  // 同秒内同指纹不会走到这里（会被 reuse 命中）；仍防一手同名覆盖
  for (let index = 2; existsSync(filePath); index += 1) {
    filePath = join(request.dir, `${base}-${index}.dump`);
  }
  await runPgDump(filePath, pgEnvFromUrl(request.databaseUrl));

  const info = await stat(filePath);
  if (info.size <= 0) {
    throw new Error(
      `迁移前备份为空文件：${filePath}（pg_dump 退出 0 但没写出数据）`,
    );
  }
  await pruneBackups(request.dir, request.keep);
  return {
    file: {
      filePath,
      fileName: basename(filePath),
      bytes: info.size,
      modifiedAtMs: info.mtimeMs,
    },
    reused: false,
  };
}

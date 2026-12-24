import { Inject, Injectable, Logger } from '@nestjs/common';
import { join, resolve } from 'path';
import { readBoolEnv, readIntEnv } from '@server/common/utils/env';
import { APP_VERSION } from '@shared/version';
import { LocalDatabaseConnection } from '../local-database.module';
import { runtimeEnvDir } from '../setup/runtime-env';
import { DEFAULT_BACKUP_KEEP, resolveBackupDir } from './migrate.backup';
import { createMigrationDb } from './migrate.db';
import {
  runMigrations,
  type MigrationRunResult,
} from './migrate.runner';

/**
 * 迁移编排（自部署专属，v1.67.0）。
 *
 * 两个入口共用同一套逻辑与配置读取，避免「重启能升、点按钮升不了」这种分裂：
 * - `runOnBoot()`：`main.local.ts` 在监听端口前调用；
 * - `retryPending()`：体检 `db-migrations` 组的 `retry-migrations` 动作调用。
 *
 * 目录与版本都是运行期读取（不是构造期快照）：客户机改 `MIGRATIONS_DIR`
 * 后重启即生效；`APP_VERSION` 缺失时写 `unknown`，不让备份文件名变成 `undefined`。
 */

export interface MigrationDirs {
  migrationsDir: string;
  backupDir: string;
}

/** 迁移目录：`MIGRATIONS_DIR` 优先，否则包内 `deploy/db/migrations`（随包随镜像） */
export function resolveMigrationsDir(): string {
  const override: string = (process.env.MIGRATIONS_DIR ?? '').trim();
  return override.length > 0
    ? resolve(override)
    : join(process.cwd(), 'deploy', 'db', 'migrations');
}

export function resolveAppVersion(): string {
  const raw: string = (process.env.APP_VERSION ?? '').trim();
  // 兜底读 shared 常量（v1.67.1）：原先只有前端持有版本，服务端备份名变成
  // `pre-migrate-unknown-…`；环境变量仍优先（可在客户机标记自定义构建）
  return raw.length > 0 ? raw : APP_VERSION;
}

function resolveDatabaseUrl(): string {
  const url: string =
    process.env.DATABASE_URL ?? process.env.SUDA_DATABASE_URL ?? '';
  return url.trim();
}

@Injectable()
export class MigrateService {
  private readonly logger = new Logger('Migrate');

  constructor(
    @Inject(LocalDatabaseConnection)
    private readonly connection: LocalDatabaseConnection,
  ) {}

  dirs(): MigrationDirs {
    return {
      migrationsDir: resolveMigrationsDir(),
      backupDir: resolveBackupDir(runtimeEnvDir()),
    };
  }

  async runOnBoot(): Promise<MigrationRunResult> {
    return this.execute(readBoolEnv('MIGRATE_ON_BOOT', true));
  }

  /** `retry-migrations` 动作：语义与重启 app 完全相同，返回一句可展示的结论 */
  async retryPending(): Promise<string> {
    const result: MigrationRunResult = await this.execute(true);
    if (result.outcome === 'applied') {
      const backup: string =
        result.backupPath !== null ? `；升级前备份 ${result.backupPath}` : '';
      return `已应用 ${result.applied.length} 个迁移（${result.applied.join(', ')}）${backup}`;
    }
    if (result.outcome === 'baseline') {
      return '已建立迁移基线（空卷 initdb 建的库，无文件需要执行）';
    }
    if (result.outcome === 'checked') {
      return '只做了检查（MIGRATE_ON_BOOT=false）：未执行任何迁移';
    }
    return '无待应用迁移：库结构已是当前版本的最新形态';
  }

  private async execute(runPending: boolean): Promise<MigrationRunResult> {
    const dirs: MigrationDirs = this.dirs();
    const backupEnabled: boolean = readBoolEnv('BACKUP_BEFORE_MIGRATE', true);
    const databaseUrl: string = resolveDatabaseUrl();
    if (backupEnabled && databaseUrl.length === 0) {
      this.logger.warn(
        '[migrate] 缺少 DATABASE_URL：无法做迁移前备份。' +
          '请补上 DATABASE_URL，或显式关闭 BACKUP_BEFORE_MIGRATE（不推荐）',
      );
    }
    return runMigrations({
      db: createMigrationDb(this.connection.client),
      dir: dirs.migrationsDir,
      appVersion: resolveAppVersion(),
      runPending,
      backup: {
        enabled: backupEnabled,
        dir: dirs.backupDir,
        keep: readIntEnv(
          'MIGRATE_BACKUP_KEEP',
          DEFAULT_BACKUP_KEEP,
          true,
        ),
        reuseMinutes: readIntEnv('MIGRATE_REUSE_BACKUP_MINUTES', 10, true),
        databaseUrl,
      },
      lockTimeoutMs: readIntEnv('MIGRATE_LOCK_TIMEOUT_MS', 300000, true),
      log: (message: string): void => this.logger.log(message),
      warn: (message: string): void => this.logger.warn(message),
    });
  }
}

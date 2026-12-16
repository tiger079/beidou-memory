import { Global, Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { readIntEnv } from '@server/common/utils/env';

/**
 * 自部署数据库：与托管形态使用同一 token（`DRIZZLE_DATABASE`），
 * 业务代码 42 个消费点零改动。
 *
 * 连接串读取顺序：DATABASE_URL → SUDA_DATABASE_URL（沙箱联调时复用平台库）。
 * 平台 DB 代理的身份注入（SET LOCAL ROLE / app.user_id）在自建连接下不存在，
 * `_created_by/_updated_by` 走列默认值 NULL —— 业务审计另走 retain_audit /
 * belief_events，不依赖这两列（见 docker-self-host-migration-plan §7.9）。
 */
export class LocalDatabaseConnection implements OnModuleDestroy {
  private readonly logger = new Logger(LocalDatabaseConnection.name);
  readonly client: ReturnType<typeof postgres>;
  readonly db: PostgresJsDatabase;

  constructor(url: string) {
    this.client = postgres(url, {
      max: readIntEnv('DATABASE_POOL_MAX', 10),
      onnotice: () => undefined,
    });
    this.db = drizzle(this.client) as PostgresJsDatabase;
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.end({ timeout: 5 });
      this.logger.log('数据库连接已关闭');
    } catch (error) {
      this.logger.warn(
        `数据库连接关闭失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function resolveDatabaseUrl(): string {
  const url: string =
    process.env.DATABASE_URL ?? process.env.SUDA_DATABASE_URL ?? '';
  if (url.trim().length === 0) {
    throw new Error(
      '自部署模式缺少数据库连接串：请设置 DATABASE_URL（postgres://user:pass@host:5432/db）',
    );
  }
  return url.trim();
}

@Global()
@Module({
  providers: [
    {
      provide: LocalDatabaseConnection,
      useFactory: (): LocalDatabaseConnection =>
        new LocalDatabaseConnection(resolveDatabaseUrl()),
    },
    {
      provide: DRIZZLE_DATABASE,
      inject: [LocalDatabaseConnection],
      useFactory: (conn: LocalDatabaseConnection): PostgresJsDatabase =>
        conn.db,
    },
  ],
  exports: [DRIZZLE_DATABASE, LocalDatabaseConnection],
})
export class LocalDatabaseModule {}

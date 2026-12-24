import { Module } from '@nestjs/common';
import { MigrateService } from './migrate.service';

/**
 * 数据库增量迁移模块（自部署专属，v1.67.0）。
 *
 * 依赖 `LocalDatabaseModule`（@Global，由 `LocalPlatformModule` 引入）提供的
 * `LocalDatabaseConnection`：迁移脚本要多语句执行，必须拿到裸 postgres.js 客户端。
 *
 * 只在 `app.local.module.ts` 注册；托管形态没有这条路径（平台库由平台管结构）。
 */
@Module({
  providers: [MigrateService],
  exports: [MigrateService],
})
export class MigrateModule {}

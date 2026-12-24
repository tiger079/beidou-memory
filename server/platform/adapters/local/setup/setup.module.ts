import { Module } from '@nestjs/common';
import { AiProvidersModule } from '@server/modules/ai-providers/ai-providers.module';
import { MigrateModule } from '../migrate/migrate.module';
import { MigrateService } from '../migrate/migrate.service';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { SetupController } from './setup.controller';
import { SetupHealthService } from './setup-health.service';
import { SetupStatusService } from './setup-status.service';
import {
  SETUP_DB_FACTS_PORT,
  readSetupDbFacts,
  type SetupDbFacts,
} from './setup-db-facts';
import { SetupWizardController } from './wizard/setup-wizard.controller';
import { SetupWizardService } from './wizard/setup-wizard.service';
import { SetupFixService } from './fix/setup-fix.service';
import {
  FIX_DB_PORT,
  createFixDb,
  type FixDbPort,
} from './fix/setup-fix.runner';
import { MIGRATE_RETRY_PORT } from './fix/setup-fix.actions';

/**
 * 部署体检模块（自部署专属）。
 *
 * ⚠️ 只在 `app.local.module.ts` 注册，且必须排在 `ViewModule`（兜底路由）之前。
 * 托管根 `app.module.ts` 不引入 → `/api/setup/*` 在托管形态 404。
 *
 * `AiProvidersModule` 只为一件事引入：`backfill-embeddings` 要按当前 provider
 * 走应用侧嵌入（自部署没有 rds_ai 函数）；模块是单例，不会重复初始化扫描定时器。
 */
@Module({
  imports: [AiProvidersModule, MigrateModule],
  controllers: [SetupController, SetupWizardController],
  providers: [
    SetupHealthService,
    SetupStatusService,
    SetupFixService,
    SetupWizardService,
    // 库事实端口：向导单测传假实现即可覆盖链路，不必连真库
    {
      provide: SETUP_DB_FACTS_PORT,
      inject: [DRIZZLE_DATABASE],
      useFactory: (db: PostgresJsDatabase) => (): Promise<SetupDbFacts> =>
        readSetupDbFacts(db),
    },
    // 修复引擎只依赖 DB 端口（不摸 drizzle 实例）：本地单测可传假实现验事务边界
    {
      provide: FIX_DB_PORT,
      inject: [DRIZZLE_DATABASE],
      useFactory: (db: PostgresJsDatabase): FixDbPort => createFixDb(db),
    },
    // 迁移重跑只暴露「retryPending」一句话能力：修复引擎不直接拿 MigrateService，
    // 避免动作层能调 runOnBoot 之类的启动专属入口
    {
      provide: MIGRATE_RETRY_PORT,
      inject: [MigrateService],
      useFactory: (migrate: MigrateService) => ({
        retryPending: (): Promise<string> => migrate.retryPending(),
      }),
    },
  ],
  exports: [SetupHealthService, SetupStatusService],
})
export class SetupModule {}

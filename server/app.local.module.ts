import { APP_FILTER } from '@nestjs/core';
import { Module } from '@nestjs/common';

import { GlobalExceptionFilter } from './common/filters/exception.filter';
import { LocalPlatformModule } from './platform/adapters/local/local-platform.module';
import { MigrateModule } from './platform/adapters/local/migrate/migrate.module';
import { SetupModule } from './platform/adapters/local/setup/setup.module';
import { LocalMcpModule } from './platform/adapters/local/mcp/mcp.module';
import { LocalNotifier } from './platform/adapters/local/local-notifier.adapter';
import { registerLocalNotifierFactory } from './platform/notifier-registry';
import { BUSINESS_MODULES } from './app.features';
import { ViewModule } from './modules/view/view.module';

/**
 * 自部署根模块（docker / 自有环境）：与托管根 `app.module.ts` 是**平行**入口。
 *
 * 差异仅在装配层：
 * - 用 `LocalPlatformModule` 替代 `PlatformModule`（本地 DB / 身份 / CSRF / 调度器）
 * - 不引入 `McpFeatureModule`（平台 MCP 网关不存在），改为装配自部署自带的
 *   `LocalMcpModule`：官方 SDK 的 Streamable HTTP，挂在 `/mcp` 与 `/mcp/<agentId>`
 * - 不引入任何私有平台依赖
 *
 * 业务模块与 shared 契约原样复用，行为差异见
 * `docs/docker-self-host-migration-plan.md` 第 7 章「功能降级与差异清单」。
 */

// 共享 MemoryModule 不 import 自部署适配（v1.57.3），通知实现由本入口注册。
registerLocalNotifierFactory(() => new LocalNotifier());

@Module({
  imports: [
    LocalPlatformModule,
    MigrateModule,
    SetupModule,
    LocalMcpModule,
    // 两根共用的业务模块清单（`server/app.features.ts`，单一事实源）
    ...BUSINESS_MODULES,
    // ⚠️ ViewModule 是兜底路由模块，必须最后注册
    ViewModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppLocalModule {}

import {
  Global,
  MiddlewareConsumer,
  Module,
  type NestModule,
} from '@nestjs/common';
import { APP_GUARD, DiscoveryModule } from '@nestjs/core';
import { CAPABILITY_PORT, type CapabilityPort } from '../../capability.port';
import { LocalDatabaseModule } from './local-database.module';
import { LocalIdentityMiddleware } from './local-identity.middleware';
import { LocalCsrfMiddleware } from './local-csrf.middleware';
import { LocalNeedLoginGuard } from './local-need-login.guard';
import { LocalReadAuthGuard } from './local-read-auth.guard';
import { LocalOpenApiKeyGuard } from './local-openapi-key.guard';
import { LocalApiPrefixGuard } from './local-api-prefix.guard';
import { LocalNotInitializedGuard } from './local-not-initialized.guard';
import { LocalAuthController } from './local-auth.controller';
import { LocalSchedulerService } from './local-scheduler.service';

/** 自部署形态没有平台能力通道：明确报错，避免静默失败 */
class UnavailableCapability implements CapabilityPort {
  load(): never {
    throw new Error(
      '自部署形态不支持平台插件能力调用；请设置 AI_PROVIDER=openai-compat',
    );
  }
}

/**
 * 自部署平台适配模块：只被自部署根 `app.local.module.ts` 引入。
 * 提供与托管形态等价的四类能力：数据库连接、身份中间件与守卫、
 * CSRF、内置调度器；能力端口为显式不可用（LLM 走 openai-compat）。
 */
@Global()
@Module({
  imports: [DiscoveryModule, LocalDatabaseModule],
  controllers: [LocalAuthController],
  providers: [
    { provide: CAPABILITY_PORT, useClass: UnavailableCapability },
    // 必须排在最前：`/api` `/openapi` 未匹配时先返回 404，不要落到 SPA 兜底路由
    { provide: APP_GUARD, useClass: LocalApiPrefixGuard },
    // 未初始化时业务接口一律 503，必须先于登录/读门禁，否则会先撞 401 让人去登录
    { provide: APP_GUARD, useClass: LocalNotInitializedGuard },
    { provide: APP_GUARD, useClass: LocalNeedLoginGuard },
    { provide: APP_GUARD, useClass: LocalReadAuthGuard },
    { provide: APP_GUARD, useClass: LocalOpenApiKeyGuard },
    LocalSchedulerService,
  ],
  exports: [CAPABILITY_PORT, LocalDatabaseModule],
})
export class LocalPlatformModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(LocalIdentityMiddleware).forRoutes('*');
    consumer.apply(LocalCsrfMiddleware).forRoutes('*');
  }
}

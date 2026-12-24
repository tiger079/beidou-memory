import { MemoryModule } from './modules/memory/memory.module';
import { MemoryConsoleModule } from './modules/memory-console/memory-console.module';

/**
 * 两个装配根共用的业务模块清单（唯一事实源）。
 *
 * 托管根 `app.module.ts` 与自部署根 `app.local.module.ts` 各写一行
 * `...BUSINESS_MODULES`，且**必须放在 `@route-section` 锚点之外**：锚点内的内容最可能被
 * 脚手架整段替换，锚点外那行是「我方的声明」，被删只可能是人手工删的。
 *
 * 只放「两根都要」的模块：
 * - 本地专属（`LocalPlatformModule`、`MigrateModule`、`SetupModule`、`LocalMcpModule`）
 *   写在 `app.local.module.ts`
 *
 * 以上两类差异必须登记在 `scripts/selfhost/parity.allow.json`（带 reason/since），
 * 由 `node scripts/selfhost/check-parity.mjs` 断言：只注册到一根且没登记的模块会红。
 */
export const BUSINESS_MODULES = [MemoryModule, MemoryConsoleModule];

/**
 * 本地形态全局守卫的**声明顺序**（`LocalPlatformModule` 的 `APP_GUARD` 必须按此顺序注册）。
 *
 * 只放类名字符串、不放类引用：本文件被两个装配根共同 import，而托管构建会剔除
 * `platform/adapters/local/**`，在这里 import 本地类会让托管构建直接失败。
 *
 * 顺序不是审美：`LocalApiPrefixGuard` 必须最先（未匹配的 `/api`、`/openapi` 先返 404，
 * 不落到 SPA 兜底），`LocalNotInitializedGuard` 必须在登录门禁之前（未初始化时先撞 401
 * 会把人引去登录页，而真正该做的是看安装向导）。
 */
export const LOCAL_GUARD_ORDER = [
  'LocalApiPrefixGuard',
  'LocalNotInitializedGuard',
  'LocalNeedLoginGuard',
  'LocalReadAuthGuard',
  'LocalOpenApiKeyGuard',
] as const;

/** 本地形态中间件声明顺序（`LocalPlatformModule.configure` 的 `consumer.apply` 顺序）。 */
export const LOCAL_MIDDLEWARE_ORDER = [
  'LocalIdentityMiddleware',
  'LocalCsrfMiddleware',
] as const;

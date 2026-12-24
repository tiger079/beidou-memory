import type { NotifierPort } from './notifier.port';
import type { AiService } from '@server/modules/memory/ai.service';

/**
 * 通知实现的**运行时注册表**：让装配方向从「业务模块 import 平台适配」
 * 改为「平台入口向业务模块注册」。
 *
 * 为什么需要它：`MemoryModule` 是业务模块，本地版导出包不含托管专属的
 * 通知适配器。若业务模块静态 import 该文件，本地版既编不过、
 * 静态校验也会报「无法解析」。注册表把这条依赖反转：
 *
 * - 托管根 `app.module.ts` 在启动装配时调用 `registerHostedNotifierFactory`；
 * - 自部署根 `app.local.module.ts` 调用 `registerLocalNotifierFactory`；
 * - 业务模块（共享层）只用 `createNotifier`，两边都未注册时降级为
 *   `LogOnlyNotifier`（端口自带的日志实现），**不 import 任何 adapter 文件**。
 *
 * 为什么连本地 adapter 也不能直连（v1.57.3）：`platform/adapters/local/*` 是
 * 自部署专属目录，共享模块 import 它等于把自部署假设钉进托管代码，
 * `check-portability` 已加反向断言拦截。
 *
 * 注册表只保存工厂函数，不 import 任何平台包。
 */

export type HostedNotifierFactory = (aiService: AiService) => NotifierPort;

let hostedFactory: HostedNotifierFactory | null = null;

export function registerHostedNotifierFactory(
  factory: HostedNotifierFactory,
): void {
  hostedFactory = factory;
}

export function hasHostedNotifierFactory(): boolean {
  return hostedFactory !== null;
}

export function getHostedNotifierFactory(): HostedNotifierFactory | null {
  return hostedFactory;
}

export type LocalNotifierFactory = () => NotifierPort;

let localFactory: LocalNotifierFactory | null = null;

/** 自部署入口注册本地通知实现（`app.local.module.ts`） */
export function registerLocalNotifierFactory(factory: LocalNotifierFactory): void {
  localFactory = factory;
}

export function getLocalNotifierFactory(): LocalNotifierFactory | null {
  return localFactory;
}

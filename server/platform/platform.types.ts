/**
 * 平台端口层：业务代码只依赖本文件，不直接 import 平台 SDK。
 *
 * 双适配器：
 * - `hosted`（缺省）：托管形态，装饰器写入与平台完全相同的元数据键，
 *   平台全局守卫 / 自动化发现服务 / MCP 模块照常生效，行为零变化。
 * - `local`：自部署形态（docker / 自有环境），由本地守卫、内置调度器、
 *   本地身份中间件提供同等契约。
 *
 * 切换单点：环境变量 PLATFORM_RUNTIME=hosted|local。
 */

export type PlatformRuntime = 'hosted' | 'local';

/** 运行形态判定：缺省托管，显式 local 才走自部署适配器 */
export function resolvePlatformRuntime(): PlatformRuntime {
  return process.env.PLATFORM_RUNTIME === 'local' ? 'local' : 'hosted';
}

export function isLocalRuntime(): boolean {
  return resolvePlatformRuntime() === 'local';
}

/** 当前请求人：业务只读 userId（审计 / 观察者 / 推送对象） */
export interface CurrentUser {
  userId?: string;
  userName?: string;
  userNameEn?: string;
  tenantId?: number;
  env?: string;
}

/**
 * 请求身份挂载点。平台形态由 `x-larkgw-suda-webuser` 网关头解析后注入；
 * 本地形态由本地身份中间件按签名 cookie 注入。业务侧只读 `userId`。
 */
export interface RequestWithUserContext {
  userContext?: CurrentUser;
}

export function readUserId(req: object): string | undefined {
  const candidate = req as RequestWithUserContext;
  return candidate.userContext?.userId;
}

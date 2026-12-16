import { SetMetadata } from '@nestjs/common';

/**
 * 登录门禁元数据键：与登录门禁元数据键一致
 * 完全一致（`authnpaas:needLogin`），因此托管形态下平台全局 AuthNPaasGuard
 * 读到本装饰器写入的元数据后行为不变；自部署形态由本地守卫读同一键。
 */
export const NEED_LOGIN_KEY = 'authnpaas:needLogin';

export interface NeedLoginMetadata {
  loginPath?: string;
}

/**
 * 标记「需要登录」。语义与平台装饰器一致：未取到 userId 时抛 401。
 * 业务 controller 统一从本文件导入，不再直接依赖平台包。
 */
export const NeedLogin = (loginPath?: string) =>
  SetMetadata<string, NeedLoginMetadata>(NEED_LOGIN_KEY, { loginPath });

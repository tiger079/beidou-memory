import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  NEED_LOGIN_KEY,
  type NeedLoginMetadata,
} from '../../need-login.decorator';
import type { RequestWithUserContext } from '../../platform.types';

/**
 * 自部署登录守卫：读与平台同名的元数据键 `authnpaas:needLogin`，
 * 未取到 userId 时抛 401 —— 语义与平台 AuthNPaasGuard 完全一致。
 * 只被自部署根注册为 APP_GUARD。
 */
@Injectable()
export class LocalNeedLoginGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const metadata: NeedLoginMetadata | undefined =
      this.reflector.getAllAndOverride<NeedLoginMetadata>(NEED_LOGIN_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
    if (metadata === undefined) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const userId: string | undefined = (
      request as Request & RequestWithUserContext
    ).userContext?.userId;
    if (userId === undefined || userId.length === 0) {
      throw new UnauthorizedException('未登录');
    }
    return true;
  }
}

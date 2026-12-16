import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { RequestWithUserContext } from '../../platform.types';
import { readAccounts } from './local-session';

/** 免登录读接口（精确路径）：安装向导状态机是登录前唯一的可见事实 */
const PUBLIC_READ_PATHS: string[] = ['/api/setup/status'];

/**
 * 安装向导写接口自带 `X-Setup-Token` 鉴权（失败 6 次锁 30 分钟），
 * 不能再被登录墙先挡一道——存量部署已配过账号时，「配置中」仍需要向导补全配置。
 * 只放行向导前缀；`/api/setup/health` 等仍按登录态处理。
 */
const WIZARD_RAW_PATH_PREFIX = '/api/setup/wizard/';

/**
 * 自部署读门禁：配置了 `CONSOLE_USERS` 后，`/api/*` 的**读**接口也要求登录。
 *
 * 为什么需要单独一道：控制台读接口（库列表、记忆全文、实体、审计）在托管形态
 * 是刻意开放的（v1.34.2 已确认，外围有平台登录墙）。自部署没有那层外围墙，
 * 只靠 `@NeedLogin` 只护住写接口 → 未登录者仍能翻看全部记忆内容。
 *
 * 边界：
 * - 未配置账号（纯内网单用户模式）时整体放行，与既有免登录模式一致；
 * - `/api/auth/*` 永远放行，否则登录本身会被自己挡住；
 * - `/openapi/*` 由 Key 守卫负责，不在本守卫范围。
 */
@Injectable()
export class LocalReadAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (readAccounts().length === 0) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const path: string = request.originalUrl.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return true;
    if (path.startsWith('/api/auth/')) return true;
    if (PUBLIC_READ_PATHS.includes(path)) return true;
    if (path.startsWith(WIZARD_RAW_PATH_PREFIX)) return true;

    const userId: string | undefined = (
      request as Request & RequestWithUserContext
    ).userContext?.userId;
    if (userId === undefined || userId.length === 0) {
      throw new UnauthorizedException('未登录');
    }
    return true;
  }
}

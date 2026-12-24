import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  SESSION_COOKIE,
  fallbackIdentity,
  issueSession,
  parseCookies,
  readAccounts,
  sessionCookieOptions,
  verifyCredentials,
  verifySession,
} from './local-session';
import { loginThrottle } from './local-login-throttle';

interface LoginBody {
  username?: string;
  password?: string;
}

interface SessionInfo {
  loggedIn: boolean;
  userId?: string;
  userName?: string;
}

/**
 * 自部署登录端点：共享口令 + 签名 cookie（不建用户表）。
 *
 * - 配置了 `CONSOLE_USERS`：需登录，账号名作为 userId（审计落库可见）
 * - 未配置：退化为固定本地身份，直接可写（纯内网隔离场景，部署文档需标注）
 *
 * 登录失败按 `IP + 账号` 限流（5 次/分钟 → 锁 30 分钟），自部署没有外围网关，
 * 这层是唯一的爆破防护。
 *
 * 只被 `LocalPlatformModule` 注册，托管形态不暴露这些路由。
 */
@Controller('api/auth')
export class LocalAuthController {
  @Post('login')
  login(
    @Body() body: LoginBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): SessionInfo {
    const accounts = readAccounts();
    if (accounts.length === 0) {
      const identity = fallbackIdentity();
      return {
        loggedIn: true,
        userId: identity.userId,
        userName: identity.userName,
      };
    }
    const username: string = (body.username ?? '').trim();
    const password: string = body.password ?? '';
    const ip: string = clientIpOf(req);
    loginThrottle.assertAllowed(ip, username);
    const account = verifyCredentials(accounts, username, password);
    if (account === null) {
      loginThrottle.recordFailure(ip, username);
      throw new BadRequestException('用户名或密码错误');
    }
    loginThrottle.recordSuccess(ip, username);
    const token: string = issueSession(account.name, account.name);
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
    return { loggedIn: true, userId: account.name, userName: account.name };
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response): { loggedIn: false } {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { loggedIn: false };
  }

  @Get('me')
  me(@Req() req: Request): SessionInfo {
    const cookies = parseCookies(req.headers.cookie);
    const token: string | undefined = cookies[SESSION_COOKIE];
    const session = token === undefined ? null : verifySession(token);
    if (session !== null) {
      return { loggedIn: true, userId: session.sub, userName: session.name };
    }
    // 配置了账号：未登录就是未登录，不能回退为固定身份
    if (readAccounts().length > 0) return { loggedIn: false };
    const identity = fallbackIdentity();
    return {
      loggedIn: true,
      userId: identity.userId,
      userName: identity.userName,
    };
  }
}

/** 限流键用的客户端 IP：`trust proxy` 已开，优先 `req.ip` */
function clientIpOf(req: Request): string {
  const ip: string | undefined = req.ip ?? req.socket?.remoteAddress;
  return ip === undefined || ip.length === 0 ? 'unknown' : ip;
}

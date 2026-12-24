import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { RequestWithUserContext } from '../../platform.types';
import { readBoolEnv } from '@server/common/utils/env';
import {
  CSRF_COOKIE,
  SESSION_COOKIE,
  fallbackIdentity,
  newCsrfToken,
  parseCookies,
  readAccounts,
  verifySession,
  type ConsoleAccount,
} from './local-session';

/**
 * `__platform__` 会被视图以单引号字符串形式注入内联脚本（`'{{{__platform__}}}'`，
 * 视图控制器是保护文件不能改），而 JSON.stringify 不会转义单引号。
 * 账号名含 `'` 或出现 `</script` 时整段脚本会语法错误、页面初始化失败，
 * 因此在写入前把危险字符换成视觉等价的安全字符。
 */
function toInlineSafe(value: string): string {
  return value
    .replace(/'/g, '’')
    .replace(/</g, '‹')
    .replace(/>/g, '›')
    .replace(/[\u2028\u2029]/g, ' ');
}

/** 本地形态下 ViewController 渲染 index.html 需要的最小运行时上下文 */
interface PlatformData {
  userId?: string;
  csrfToken?: string;
  basename?: string;
  [key: string]: unknown;
}

/**
 * 自部署身份中间件：签名 cookie → `req.userContext`（合同同平台），
 * 同时补齐视图渲染需要的 `__platform_data__`（basename 固定 `/`）。
 *
 * 未登录时不抛错（与平台一致：由 NeedLogin 守卫在受保护路由上抛 401），
 * 这样控制台读接口与登录态检查可以共存。
 */
@Injectable()
export class LocalIdentityMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    // 每请求读，与 LocalAuthController 同源：构造期快照会让运行期改
    // CONSOLE_USERS 后「登录/me 认为无账号、身份中间件仍认为有账号」判断分裂。
    const accounts: ConsoleAccount[] = readAccounts();
    const cookies: Record<string, string> = parseCookies(req.headers.cookie);

    let userId: string | undefined;
    let userName: string | undefined;
    const token: string | undefined = cookies[SESSION_COOKIE];
    if (token !== undefined) {
      const session = verifySession(token);
      if (session !== null) {
        userId = session.sub;
        userName = session.name;
      }
    }

    if (userId === undefined && accounts.length === 0) {
      const identity = fallbackIdentity();
      userId = identity.userId;
      userName = identity.userName;
    }

    const target = req as Request &
      RequestWithUserContext & { __platform_data__?: PlatformData };
    target.userContext = {
      userId,
      userName,
      env: process.env.NODE_ENV === 'production' ? 'runtime' : 'preview',
    };

    let csrfToken: string = cookies[CSRF_COOKIE] ?? '';
    if (csrfToken.length === 0) {
      csrfToken = newCsrfToken();
      res.cookie(CSRF_COOKIE, csrfToken, {
        httpOnly: false,
        sameSite: 'lax',
        path: '/',
        secure: readBoolEnv('COOKIE_SECURE', false),
      });
    }

    const platformData: PlatformData = {
      userId: userId === undefined ? undefined : toInlineSafe(userId),
      csrfToken,
      basename: '/',
      userName: userName === undefined ? undefined : toInlineSafe(userName),
    };
    target.__platform_data__ = platformData;
    next();
  }
}

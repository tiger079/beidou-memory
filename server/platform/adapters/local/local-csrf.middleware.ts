import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  parseCookies,
  requiresCsrf,
} from './local-session';

/**
 * 自部署 CSRF 中间件：双提交模式（cookie `hm-csrf` 与请求头 `x-hm-csrf-token`
 * 字面相等），只校验 `/api/*` 写方法。
 *
 * 豁免：`/api/auth/login`（尚无会话）、`/api/setup/wizard/*`（URL token 解锁，
 * 不依赖 cookie 会话，不存在 CSRF 威胁模型；豁免后 `curl -H "X-Setup-Token: …"`
 * 可直接完成自动化部署）、`/openapi/*`（Bearer Key 通道，不走 cookie）。
 *
 * 失败时必须**直接写响应**：中间件里 throw 不经过全局异常过滤器（APP_FILTER 只覆盖
 * 守卫与路由链），会落到 Express 默认错误页返回 500 HTML，前端拿不到 403 语义。
 */
@Injectable()
export class LocalCsrfMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const path: string = req.originalUrl.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return next();
    if (path === '/api/auth/login') return next();
    if (path.startsWith('/api/setup/wizard/')) return next();
    if (!requiresCsrf(req.method)) return next();

    const cookies: Record<string, string> = parseCookies(req.headers.cookie);
    const cookieToken: string = cookies[CSRF_COOKIE] ?? '';
    const headerValue: string | string[] | undefined = req.headers[CSRF_HEADER];
    const headerToken: string = Array.isArray(headerValue)
      ? (headerValue[0] ?? '')
      : (headerValue ?? '');
    if (cookieToken.length === 0 || cookieToken !== headerToken) {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'CSRF 校验失败，请刷新页面后重试',
          timestamp: Date.now(),
        },
      });
      return;
    }
    next();
  }
}

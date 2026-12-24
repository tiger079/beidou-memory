import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { ViewController } from '@server/modules/view/view.controller';

/**
 * `/api` `/openapi` 前缀不允许落到 SPA catch-all。
 *
 * `ViewController` 的 `@Get(['/', '*'])` 是兜底路由（`view.controller.ts` 是平台
 * 保护文件，不改它）。没匹配上的 `GET /api/xxx` 会命中它并返回 **200 + HTML**——
 * 调用方（智能体、脚本）拿到 HTML 而不是 JSON 错误，会把「路径写错」误判成服务异常。
 *
 * 这里在守卫层（早于控制器、也早于读鉴权）识别「这次命中的是兜底路由且路径是
 * API 前缀」，直接抛 404，由全局异常过滤器输出 `application/json`。
 */
@Injectable()
export class LocalApiPrefixGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getClass() !== ViewController) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const path: string = (request.originalUrl.split('?')[0] ?? '').trim();
    if (
      path === '/api' ||
      path.startsWith('/api/') ||
      path === '/openapi' ||
      path.startsWith('/openapi/')
    ) {
      throw new NotFoundException(
        `接口不存在：${request.method} ${path}（未匹配到控制器）`,
      );
    }
    return true;
  }
}

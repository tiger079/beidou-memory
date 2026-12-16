import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { isSetupPending } from './setup/setup-state';
import { readMcpEnabled } from './mcp/mcp-scope';

/**
 * 未初始化闸门：状态不是 `initialized` 时，业务接口统一 503 `not_initialized`。
 *
 * 为什么需要它：向导期允许「配置不全也起容器」（否则没有向导入口），
 * 此时业务代码一被调用就撞 `requireEnv` → 500 + 堆栈，既难懂也没意义。
 * 明确 503 + 固定 code，前端才能把用户导到向导页。
 *
 * 白名单：向导自身、登录（登出/会话探测）、健康检查。`/openapi/*` 与 `/mcp` 不放行——
 * 未初始化时没有 Key 也没有库，放行只会返回一堆 500。
 */
const ALLOWED_PREFIXES: string[] = [
  '/api/setup/',
  '/api/auth/',
  '/api/health',
];

@Injectable()
export class LocalNotInitializedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!isSetupPending()) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const path: string = request.originalUrl.split('?')[0] ?? '';
    const isMcp: boolean = path === '/mcp' || path.startsWith('/mcp/');
    // MCP_ENABLED=false 时 /mcp 应表现为「不存在」（控制器返回 404），
    // 不能被未初始化闸门抢先判成 503
    const isApi: boolean =
      path.startsWith('/api/') ||
      path === '/api' ||
      path.startsWith('/openapi/') ||
      (isMcp && readMcpEnabled());
    if (!isApi) return true;
    if (ALLOWED_PREFIXES.some((prefix: string): boolean => path.startsWith(prefix))) {
      return true;
    }

    throw new ServiceUnavailableException({
      code: 'not_initialized',
      message: '部署尚未完成初始化：请打开 /setup 完成安装向导',
    });
  }
}

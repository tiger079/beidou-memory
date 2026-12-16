import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { eq } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { apiKeys } from '@server/database/schema';
import { resolveActiveApiKey, type ResolvedApiKey } from '@server/modules/memory/api-key.shared';
import { loadKeyBindings, matchKey } from './local-openapi-keys';

/**
 * 自部署形态的 openapi 鉴权：平台网关不存在，必须在应用内补一道。
 *
 * 配置 `OPENAPI_API_KEYS`，调用方用 `Authorization: Bearer <key>` 访问 `/openapi/*`：
 * - `{"<agentId>":"<key>"}`（推荐）：每枚 Key 只能访问所属智能体，跨智能体 401；
 * - `keyA,keyB`（旧格式，兼容）：任何有效 Key 可访问全部智能体，无隔离。
 *
 * **未配置时 fail-closed**：返回 503 并提示如何配置，而不是放行。
 * 控制台（`/api/*`）不受影响，因此「不接入智能体」的部署无需配置。
 *
 * v1.93.0：除环境变量外还认控制台签发的库内凭证（api_keys 表）。两者都没有时
 * 仍然 503（通道视为未开启）；只要有一种在管，无效 Key 就回 401，语义不混。
 */
@Injectable()
export class LocalOpenApiKeyGuard implements CanActivate {
  private readonly logger = new Logger('OpenApiKeyGuard');

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const path: string = (request.originalUrl.split('?')[0] ?? '').trim();
    if (!path.startsWith('/openapi/') && path !== '/openapi') return true;

    const header: string = request.headers.authorization ?? '';
    const token: string = header.startsWith('Bearer ')
      ? header.slice('Bearer '.length).trim()
      : '';
    const agentId: string | undefined = agentIdOfPath(path);
    const envBindings = loadKeyBindings();

    // 库内凭证通道：命中即放行；路径带 agentId 时凭证必须绑定同一智能体
    // （未绑定 agent 的凭证不得跨库用，与 MCP 单库路径同口径）
    if (token.length > 0) {
      const dbKey = await this.resolveDbKey(token);
      if (dbKey !== null) {
        if (agentId !== undefined && dbKey.agentId !== agentId) {
          throw new UnauthorizedException('API Key 无效或无权访问该智能体');
        }
        return true;
      }
    }

    if (envBindings.length === 0 && !(await this.hasActiveDbKeys())) {
      throw new ServiceUnavailableException(
        '自部署模式未配置 OPENAPI_API_KEYS，openapi 通道已关闭；' +
          '如需智能体接入，请配置 {"<agentId>":"<key>"} 后在控制台签发凭证',
      );
    }

    const binding = matchKey(token, agentId);
    if (binding === null) {
      throw new UnauthorizedException(
        agentId === undefined
          ? 'API Key 无效，或该 Key 未绑定当前 openapi 路径（需按智能体绑定）'
          : 'API Key 无效或无权访问该智能体',
      );
    }
    return true;
  }

  /** 查库失败不能变成 500：按「库内来源不可用」降级（fail-closed，env 命中不受影响） */
  private async resolveDbKey(
    token: string,
  ): Promise<ResolvedApiKey | null> {
    try {
      return await resolveActiveApiKey(this.db, token);
    } catch (error) {
      this.logger.warn(`库内凭证校验失败，按未命中处理：${String(error)}`);
      return null;
    }
  }

  /** 只要库里还有启用中的凭证，通道就算已开启（无效 Key 回 401 而不是 503） */
  private async hasActiveDbKeys(): Promise<boolean> {
    try {
      const rows = await this.db
        .select({ id: apiKeys.id })
        .from(apiKeys)
        .where(eq(apiKeys.status, 'active'))
        .limit(1);
      return rows.length > 0;
    } catch (error) {
      this.logger.warn(`库内凭证计数失败，本次按 env 口径判定：${String(error)}`);
      return false;
    }
  }
}

/** 从 `/openapi/memory/agents/<agentId>/...` 取字面 agentId */
function agentIdOfPath(path: string): string | undefined {
  const marker = '/openapi/memory/agents/';
  if (!path.startsWith(marker)) return undefined;
  const rest: string = path.slice(marker.length);
  const segment: string = rest.split('/')[0] ?? '';
  return segment.length > 0 ? segment : undefined;
}

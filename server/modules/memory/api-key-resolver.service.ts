import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { resolveActiveApiKey } from './api-key.shared';
import type { ApiKeyResolver } from './openapi-access.service';

/**
 * 供 MemoryModule 内的 OpenApiAccessService 解析库内签发凭证。
 *
 * 之所以放在 MemoryModule 而不是直接复用控制台的 ApiKeysService：控制台模块
 * import 了 MemoryModule，反向注入会形成模块环。解析逻辑本身在
 * `api-key.shared.ts`，两侧共用一份。
 */
@Injectable()
export class ApiKeyDbResolver implements ApiKeyResolver {
  private readonly logger = new Logger(ApiKeyDbResolver.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  async resolve(
    plaintext: string,
  ): Promise<{ id: string; agentId: string | null; bankId: string | null } | null> {
    return resolveActiveApiKey(this.db, plaintext, (message: string) => {
      this.logger.warn(`刷新凭证活跃时间失败：${message}`);
    });
  }
}

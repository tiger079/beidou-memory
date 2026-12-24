import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { eq } from 'drizzle-orm';
import { agents } from '@server/database/schema';

/**
 * 库内接入凭证解析端口：实现方在 MemoryConsoleModule（ApiKeysService）。
 * 放在这里而不是 console 侧，是为了让 memory 模块只依赖常量、不 import console 服务（避免环依赖）。
 */
export const API_KEY_RESOLVER = 'API_KEY_RESOLVER';

export interface ApiKeyResolver {
  resolve(plaintext: string): Promise<{
    id: string;
    agentId: string | null;
    bankId: string | null;
  } | null>;
}

export interface ResolvedAgent {
  agentId: string;
  bankId: string;
  /** 命中库内凭证时回填凭证 id（env / 平台 Key 通道为空） */
  keyId?: string | null;
  /** 本次凭证来源：database=库内签发，env=环境变量/平台 Key */
  source?: 'database' | 'env';
}

/** 凭证解析结果：与 ResolvedAgent 同构，另带来源标记 */
export interface ResolvedCredential {
  keyId: string;
  agentId: string | null;
  bankId: string | null;
  source: 'database' | 'env';
}

@Injectable()
export class OpenApiAccessService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    // 未装配库内凭证时（未启用控制台签发）保持 env / 平台 Key 既有路径
    @Optional()
    @Inject(API_KEY_RESOLVER)
    private readonly keyResolver: ApiKeyResolver | null,
  ) {}

  /**
   * env / 平台 Key 判定之前的库内凭证通道：命中即视为合法。
   * 未命中返回 null，调用方继续走原有 env Key 校验，行为与改造前一致。
   */
  async resolveCredential(
    plaintext: string,
  ): Promise<ResolvedCredential | null> {
    const value = (plaintext ?? '').trim();
    if (value.length === 0) return null;
    const resolver = this.keyResolver;
    if (!resolver) return null;
    const hit = await resolver.resolve(value);
    if (!hit) return null;
    return {
      keyId: hit.id,
      agentId: hit.agentId,
      bankId: hit.bankId,
      source: 'database',
    };
  }

  async resolveActiveAgent(agentId: string): Promise<ResolvedAgent> {
    const rows = await this.db
      .select()
      .from(agents)
      .where(eq(agents.id, agentId));
    const agent = rows[0];
    if (!agent) throw new NotFoundException('智能体不存在');
    if (agent.status !== 'active') {
      throw new ForbiddenException('智能体未处于接入状态，操作被拒绝');
    }
    return { agentId: agent.id, bankId: agent.bankId };
  }
}

import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { and, count, desc, eq, gte, inArray, type SQL } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { agents, apiCallLogs, apiKeys } from '@server/database/schema';
import type {
  ApiKeyListResponse,
  ApiKeyRecord,
  CreateApiKeyResult,
} from '@shared/api.interface';
import type { ApiKeyResolver } from '../memory/openapi-access.service';
import { hashApiKey, resolveActiveApiKey } from '../memory/api-key.shared';
import { toIso, toIsoOrNull } from './serialize.util';

/** Key 外观：bdk_ + 8 位 base62（展示前缀取自全串前 12 位）+ 32 位 hex 随机 */
const KEY_PREFIX = 'bdk';
const PREFIX_CHARS = 8;
const SECRET_BYTES = 16;
const DISPLAY_PREFIX_LEN = 12;
const LABEL_MAX = 100;
const CALL_WINDOW_MS = 24 * 60 * 60 * 1000;
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const randomBase62 = (length: number): string => {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += BASE62[randomInt(BASE62.length)];
  }
  return out;
};

const generatePlaintext = (): string =>
  `${KEY_PREFIX}_${randomBase62(PREFIX_CHARS)}_` +
  randomBytes(SECRET_BYTES).toString('hex');

/** 库里只存哈希，明文永不回读；哈希规则与鉴权侧共用一份（api-key.shared.ts） */
const hashKey = hashApiKey;

/**
 * 接入凭证（API Key）签发 / 禁用 / 列表。
 * 同时作为 MemoryModule 的 API_KEY_RESOLVER 实现，供 openapi 通道解析库内 Key。
 */
@Injectable()
export class ApiKeysService implements ApiKeyResolver {
  private readonly logger = new Logger(ApiKeysService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  async issue(agentId: string, label: string): Promise<CreateApiKeyResult> {
    const trimmed = (label ?? '').trim();
    if (trimmed.length === 0) {
      throw new BadRequestException('凭证名称不能为空');
    }
    if (trimmed.length > LABEL_MAX) {
      throw new BadRequestException(`凭证名称不能超过 ${LABEL_MAX} 个字符`);
    }

    const agentRows = await this.db
      .select()
      .from(agents)
      .where(eq(agents.id, agentId));
    const agent = agentRows[0];
    if (!agent) throw new NotFoundException('智能体不存在');

    const plaintext = generatePlaintext();
    const rows = await this.db
      .insert(apiKeys)
      .values({
        bankId: agent.bankId,
        agentId: agent.id,
        label: trimmed,
        keyPrefix: plaintext.slice(0, DISPLAY_PREFIX_LEN),
        keyHash: hashKey(plaintext),
        status: 'active',
      })
      .returning();
    const row = rows[0];
    if (!row) throw new BadRequestException('凭证创建失败');

    return {
      record: this.mapRecord(row, agent.agentName, 0),
      plaintext,
    };
  }

  async list(filters: {
    agentId?: string;
    bankId?: string;
  }): Promise<ApiKeyListResponse> {
    const conditions: SQL[] = [];
    if (filters.agentId) conditions.push(eq(apiKeys.agentId, filters.agentId));
    if (filters.bankId) conditions.push(eq(apiKeys.bankId, filters.bankId));

    const rows = await this.db
      .select({ key: apiKeys, agentName: agents.agentName })
      .from(apiKeys)
      .leftJoin(agents, eq(apiKeys.agentId, agents.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(apiKeys.createdAt));

    // 一条 group by 取全部 key 的 24h 调用次数，避免逐条查询
    const counts = new Map<string, number>();
    const keyIds = rows.map((row) => row.key.id);
    if (keyIds.length > 0) {
      const since = new Date(Date.now() - CALL_WINDOW_MS);
      const countRows = await this.db
        .select({ keyId: apiCallLogs.keyId, cnt: count() })
        .from(apiCallLogs)
        .where(
          and(
            inArray(apiCallLogs.keyId, keyIds),
            gte(apiCallLogs.createdAt, since),
          ),
        )
        .groupBy(apiCallLogs.keyId);
      for (const row of countRows) {
        if (row.keyId) counts.set(row.keyId, Number(row.cnt));
      }
    }

    return {
      items: rows.map((row) =>
        this.mapRecord(row.key, row.agentName, counts.get(row.key.id) ?? 0),
      ),
      managedBy: 'database',
    };
  }

  async disable(id: string): Promise<{ record: ApiKeyRecord }> {
    const rows = await this.db
      .select({ key: apiKeys, agentName: agents.agentName })
      .from(apiKeys)
      .leftJoin(agents, eq(apiKeys.agentId, agents.id))
      .where(eq(apiKeys.id, id));
    const found = rows[0];
    if (!found) throw new NotFoundException('凭证不存在');

    let row = found.key;
    if (row.status !== 'disabled') {
      const updated = await this.db
        .update(apiKeys)
        .set({ status: 'disabled', updatedAt: new Date() })
        .where(eq(apiKeys.id, id))
        .returning();
      const next = updated[0];
      if (next) row = next;
    }

    const calls24h = await this.countKeyCalls(id);
    return { record: this.mapRecord(row, found.agentName, calls24h) };
  }

  /** 未命中返回 null；命中只刷新活跃 key，disabled 一律不解 */
  async resolve(
    plaintext: string,
  ): Promise<{ id: string; agentId: string | null; bankId: string | null } | null> {
    return resolveActiveApiKey(this.db, plaintext, (message: string) => {
      this.logger.warn(`刷新凭证活跃时间失败：${message}`);
    });
  }

  private async countKeyCalls(id: string): Promise<number> {
    const since = new Date(Date.now() - CALL_WINDOW_MS);
    const rows = await this.db
      .select({ cnt: count() })
      .from(apiCallLogs)
      .where(
        and(
          eq(apiCallLogs.keyId, id),
          gte(apiCallLogs.createdAt, since),
        ),
      );
    return Number(rows[0]?.cnt ?? 0);
  }

  private mapRecord(
    row: typeof apiKeys.$inferSelect,
    agentName: string | null,
    calls24h: number,
  ): ApiKeyRecord {
    return {
      id: row.id,
      label: row.label,
      agentId: row.agentId,
      agentName,
      bankId: row.bankId,
      prefix: row.keyPrefix,
      status: row.status === 'disabled' ? 'disabled' : 'active',
      lastUsedAt: toIsoOrNull(row.lastUsedAt),
      createdAt: toIso(row.createdAt),
      calls24h,
    };
  }
}

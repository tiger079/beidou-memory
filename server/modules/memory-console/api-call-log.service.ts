import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, count, desc, eq, gte, type SQL } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { agents, apiCallLogs, apiKeys } from '@server/database/schema';
import {
  API_CHANNELS,
  type ApiCallLogList,
  type ApiCallLogQuery,
  type ApiChannel,
} from '@shared/api.interface';
import { resolvePage } from './console-mappers';
import { toIso } from './serialize.util';

const DETAIL_MAX = 500;
const OPERATION_MAX = 64;
const STATUS_MAX = 20;
const CHANNEL_WINDOW_MS = 24 * 60 * 60 * 1000;

const toChannel = (value: string): ApiChannel =>
  (API_CHANNELS as readonly string[]).includes(value)
    ? (value as ApiChannel)
    : 'other';

export interface ApiCallLogInput {
  bankId: string | null;
  agentId: string | null;
  channel: ApiChannel;
  operation: string;
  status: string;
  latencyMs: number;
  keyId: string | null;
  detail?: string | null;
}

@Injectable()
export class ApiCallLogService {
  private readonly logger = new Logger(ApiCallLogService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  /** 调用记录不阻塞调用方：写失败只告警，绝不抛出 */
  record(input: ApiCallLogInput): void {
    void this.persist(input);
  }

  async list(query: ApiCallLogQuery): Promise<ApiCallLogList> {
    const { page, pageSize } = resolvePage(query);

    const conditions: SQL[] = [eq(apiCallLogs.bankId, query.bankId)];
    if (query.agentId) conditions.push(eq(apiCallLogs.agentId, query.agentId));
    if (query.channel) {
      conditions.push(eq(apiCallLogs.channel, query.channel));
    }
    const where = and(...conditions);

    const since = new Date(Date.now() - CHANNEL_WINDOW_MS);
    const [totalRows, rows, channelRows] = await Promise.all([
      this.db.select({ cnt: count() }).from(apiCallLogs).where(where),
      this.db
        .select({
          log: apiCallLogs,
          agentName: agents.agentName,
          keyPrefix: apiKeys.keyPrefix,
        })
        .from(apiCallLogs)
        .leftJoin(agents, eq(apiCallLogs.agentId, agents.id))
        .leftJoin(apiKeys, eq(apiCallLogs.keyId, apiKeys.id))
        .where(where)
        .orderBy(desc(apiCallLogs.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      // 通道分布固定按该库最近 24h 统计（与列表筛选条件无关）
      this.db
        .select({ channel: apiCallLogs.channel, cnt: count() })
        .from(apiCallLogs)
        .where(
          and(
            eq(apiCallLogs.bankId, query.bankId),
            gte(apiCallLogs.createdAt, since),
          ),
        )
        .groupBy(apiCallLogs.channel),
    ]);

    const byChannel: Record<string, number> = {};
    for (const channel of API_CHANNELS) byChannel[channel] = 0;
    for (const row of channelRows) {
      byChannel[toChannel(row.channel)] = Number(row.cnt);
    }

    return {
      items: rows.map((row) => ({
        id: row.log.id,
        agentId: row.log.agentId,
        agentName: row.agentName ?? null,
        bankId: row.log.bankId,
        channel: toChannel(row.log.channel),
        operation: row.log.operation,
        status: row.log.status,
        latencyMs: row.log.latencyMs,
        keyPrefix: row.keyPrefix ?? null,
        detail: row.log.detail,
        createdAt: toIso(row.log.createdAt),
      })),
      total: Number(totalRows[0]?.cnt ?? 0),
      page,
      pageSize,
      byChannel,
    };
  }

  private async persist(input: ApiCallLogInput): Promise<void> {
    try {
      await this.db.insert(apiCallLogs).values({
        bankId: input.bankId,
        agentId: input.agentId,
        channel: input.channel,
        operation: input.operation.slice(0, OPERATION_MAX),
        status: input.status.slice(0, STATUS_MAX),
        latencyMs: Number.isFinite(input.latencyMs)
          ? Math.max(0, Math.round(input.latencyMs))
          : 0,
        keyId: input.keyId,
        detail:
          input.detail === null || input.detail === undefined
            ? null
            : input.detail.slice(0, DETAIL_MAX),
      });
    } catch (error) {
      this.logger.warn(
        `调用记录写入失败 channel=${input.channel} ` +
          `operation=${input.operation}：` +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }
}

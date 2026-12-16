import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { BankListItem, MemoryItem, RecallResponse } from '@shared/api.interface';
import { BanksService } from '@server/modules/memory/banks.service';
import { RecallService } from '@server/modules/memory/recall.service';
import { RetainService } from '@server/modules/memory/retain.service';
import { SkillLifecycleService } from '@server/modules/memory/skill-lifecycle.service';
import { OpenApiAccessService } from '@server/modules/memory/openapi-access.service';
import { ApiCallLogWriter } from '@server/modules/memory/api-call-log.writer';
import type { McpScope, McpKeySource } from './mcp-scope';
import { createMcpKeySource } from './mcp-key-source';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { openMcpSession } from './mcp-server.factory';
import { McpSessionStore } from './mcp-session';
import { probeMcpRuntime, type McpRuntimeStatus } from './mcp-runtime.check';
import type {
  McpBankSummary,
  McpMemoryServices,
  McpRecallParams,
  McpRecallView,
  McpRetainParams,
  McpRetainStatusView,
  McpRetainView,
  McpSkillTrialParams,
  McpSkillTrialView,
} from './mcp-tools';

const SWEEP_INTERVAL_MS = 60_000;

function recallItemOf(item: MemoryItem): Record<string, unknown> {
  const picked: Record<string, unknown> = {
    id: item.id,
    network: item.network,
    content: item.content,
    sourceRef: item.sourceRef,
    occurredAt: item.occurredAt,
    entities: item.entities,
  };
  if (item.createdAt !== undefined) picked.createdAt = item.createdAt;
  if (item.category !== undefined) picked.category = item.category;
  if (item.eta !== undefined) picked.eta = item.eta;
  if (item.status !== undefined) picked.status = item.status;
  if (item.skillCardId !== undefined) picked.skillCardId = item.skillCardId;
  if (item.lowRelevance !== undefined) picked.lowRelevance = item.lowRelevance;
  if (item.supersededBy !== undefined) picked.supersededBy = item.supersededBy;
  if (item.refId !== undefined) picked.refId = item.refId;
  if (item.speaker !== undefined) picked.speaker = item.speaker;
  if (item.tags !== undefined) picked.tags = item.tags;
  if (item.context !== undefined) picked.context = item.context;
  if (item.sourceFacts !== undefined) picked.sourceFacts = item.sourceFacts;
  return picked;
}

/**
 * 自部署 MCP 的业务装配：把共享 service 适配成工具侧的窄接口
 * （`McpMemoryServices`），并管理 `Mcp-Session-Id` 会话表。
 *
 * **不重写业务**：检索、提取、技能卡生命周期全部复用 MemoryModule 导出的服务；
 * 本文件只做「作用域 → bankId」和「返回结构整形」。
 */
@Injectable()
export class LocalMcpService
  implements McpMemoryServices, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger('LocalMcp');
  private readonly store = new McpSessionStore();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** 启动期自检结论（构造期即算出，控制器闸门直接读） */
  readonly status: McpRuntimeStatus;
  /** 认 env 与控制台签发的库内凭证（v1.94.2 起） */
  readonly keySource: McpKeySource;

  constructor(
    private readonly banksService: BanksService,
    private readonly recallService: RecallService,
    private readonly retainService: RetainService,
    private readonly skillLifecycle: SkillLifecycleService,
    private readonly accessService: OpenApiAccessService,
    private readonly callLog: ApiCallLogWriter,
    @Inject(DRIZZLE_DATABASE) db: PostgresJsDatabase,
  ) {
    this.keySource = createMcpKeySource(db);
    // 纯内存装配（建 server + 注册工具），不连 DB、不连传输，不拖启动
    this.status = probeMcpRuntime();
    if (this.status.ok) {
      this.logger.log(this.status.message);
    } else {
      // 必须 error 级：装配失败时 /mcp* 会全局 503，不报清楚会被当成路由/Key 问题
      this.logger.error(this.status.message);
    }
  }

  onModuleInit(): void {
    this.timer = setInterval((): void => {
      void this.store
        .sweep()
        .then((ids: string[]): void => {
          if (ids.length > 0) {
            this.logger.log(`MCP 会话空闲回收 ${ids.length} 个`);
          }
        })
        .catch((): void => undefined);
    }, SWEEP_INTERVAL_MS);
    // 不让回收定时器拖住进程退出
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer !== null) clearInterval(this.timer);
    await this.store.closeAll();
  }

  get sessions(): McpSessionStore {
    return this.store;
  }

  /** 单库路径：把 agentId 解析成 bankId（不存在 404 / 未接入 403 由 service 抛） */
  async resolveAgent(agentId: string): Promise<{ bankId: string }> {
    const agent = await this.accessService.resolveActiveAgent(agentId);
    return { bankId: agent.bankId };
  }

  /**
   * 建一个新会话：server（已按作用域注册工具）+ transport。
   * 会话 id 由 transport 在 initialize 时生成，经 `onsessioninitialized` 落表。
   */
  async openSession(input: {
    scope: McpScope;
    authenticated: boolean;
  }): Promise<StreamableHTTPServerTransport> {
    return openMcpSession({
      services: this,
      scope: input.scope,
      authenticated: input.authenticated,
      store: this.store,
      onError: (error: Error): void => {
        this.logger.warn(`MCP transport 错误：${error.message}`);
      },
      recordCall: (tool: string, outcome: string, latencyMs: number): void => {
        const scope = input.scope;
        this.callLog.record({
          bankId: scope.mode === 'single' ? scope.bankId : null,
          agentId: scope.mode === 'single' ? scope.agentId : null,
          channel: 'mcp',
          operation: tool,
          status: outcome,
          latencyMs,
          detail: scope.mode === 'single' ? null : '多库路径，bankId 由工具参数决定',
        });
      },
    });
  }

  async listBanks(): Promise<McpBankSummary[]> {
    const rows: BankListItem[] = await this.banksService.listBanks();
    return rows.map(
      (row: BankListItem): McpBankSummary => ({
        id: row.id,
        name: row.name,
        background: row.background,
        isShared: row.isShared,
        agentCount: row.agentCount,
      }),
    );
  }

  async recall(params: McpRecallParams): Promise<McpRecallView> {
    const result: RecallResponse = await this.recallService.recall({
      bankId: params.bankId,
      query: params.query,
      tokenBudget: params.tokenBudget,
      rerank: params.rerank,
      // 与 openapi 通道一致：缺省不串 LLM 去重，避免每次召回都多一次模型调用
      dedup: false,
      preferObservations: params.preferObservations,
      networks: params.networks,
      includeSourceFacts: params.includeSourceFacts,
      sourceFactsTokenBudget: params.sourceFactsTokenBudget,
      speakers: params.speakers,
      tags: params.tags,
    });
    return {
      truncated: result.trace.truncated,
      usedTokens: result.trace.usedTokens,
      tokenBudget: result.trace.tokenBudget,
      items: result.items.map(recallItemOf),
    };
  }

  async retain(params: McpRetainParams): Promise<McpRetainView> {
    const result = await this.retainService.enqueueAsync({
      bankId: params.bankId,
      content: params.content ?? '',
      source: params.source,
      taskId: params.taskId,
      occurredAt: params.occurredAt,
      skipIntegration: params.skipIntegration,
      skillCard: params.skillCard,
      speaker: params.speaker,
      messages: params.messages,
      context: params.context,
      tags: params.tags,
    });
    return { auditId: result.auditId, status: result.status };
  }

  async retainStatus(
    bankId: string,
    auditId: string,
  ): Promise<McpRetainStatusView> {
    const result = await this.retainService.getStatus(bankId, auditId);
    return {
      auditId: result.auditId,
      status: result.status,
      detail: result.detail,
      createdAt: result.createdAt,
    };
  }

  async skillTrial(params: McpSkillTrialParams): Promise<McpSkillTrialView> {
    const result = await this.skillLifecycle.applyTrial(
      params.bankId,
      params.skillCardId,
      params.agentId,
      params.outcome,
      params.note,
      params.occurredAt,
    );
    return {
      status: result.status,
      eta: result.eta,
      trialsAttempted: result.trialsAttempted,
      trialsPassed: result.trialsPassed,
      cardStatus: result.cardStatus,
    };
  }
}

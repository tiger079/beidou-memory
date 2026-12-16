import {
  BadRequestException,
  Body,
  Controller,
  GoneException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type {
  ContentRefFulltext,
  EpisodeIngestResult,
  RecallResponse,
  RetainEnqueueResult,
  RetainStatusResult,
  SkillTrialResult,
} from '@shared/api.interface';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  OpenApiContentRefDto,
  OpenApiRecallDto,
  OpenApiRetainDto,
  SkillTrialDto,
} from './dto/openapi-memory.dto';
import { OpenApiEpisodeDto } from './dto/episode.dto';
import { EpisodeIngestService } from './skill-auto/episode-ingest.service';
import { loadContentRefFulltext } from './content-ref.shared';
import { OpenApiAccessService } from './openapi-access.service';
import type { ResolvedAgent } from './openapi-access.service';
import { ApiCallLogWriter } from './api-call-log.writer';
import { RecallService } from './recall.service';
import { RetainService } from './retain.service';
import { SkillLifecycleService } from './skill-lifecycle.service';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEGACY_GONE_MESSAGE =
  '该路径已下线（T6 通道隔离修复）：agentId 已编入路径，请改用 /openapi/memory/agents/<agentId>/<operation>，调用示例见控制台「智能体管理-接入卡」';

function assertUuid(value: string, field: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new BadRequestException(`${field} 必须是合法 UUID`);
  }
}

/**
 * 通道 C 无人值守开放接口（网关 API Key 鉴权，不加 @NeedLogin）。
 *
 * T6 通道隔离：agentId 编入静态路径段，归属边界由网关 Key scope 的
 * 字面路径比对承担（每枚 Key 只授权所属 agent 的路径字面值）；
 * 应用侧另校验 path 与 body 的 agentId 一致，不一致返回 400。
 */
@Controller('openapi/memory/agents/:agentId')
export class MemoryOpenApiController {
  constructor(
    private readonly accessService: OpenApiAccessService,
    private readonly retainService: RetainService,
    private readonly recallService: RecallService,
    private readonly skillLifecycleService: SkillLifecycleService,
    private readonly episodeIngestService: EpisodeIngestService,
    private readonly callLog: ApiCallLogWriter,
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 统一记一行调用记录：成功/失败都记，不阻断业务（写入方自己吞错） */
  private async withCall<T>(
    agent: ResolvedAgent,
    operation: string,
    run: () => Promise<T>,
  ): Promise<T> {
    const startedAt: number = Date.now();
    const base = {
      bankId: agent.bankId,
      agentId: agent.agentId,
      channel: 'openapi' as const,
      operation,
      keyId: agent.keyId ?? null,
    };
    try {
      const result: T = await run();
      this.callLog.record({ ...base, status: 'ok', latencyMs: Date.now() - startedAt });
      return result;
    } catch (error) {
      this.callLog.record({
        ...base,
        status: 'failed',
        latencyMs: Date.now() - startedAt,
        detail: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  @Post('retain')
  async retain(
    @Param('agentId') agentId: string,
    @Body() dto: OpenApiRetainDto,
  ): Promise<RetainEnqueueResult> {
    assertUuid(agentId, 'agentId');
    if (dto.agentId !== agentId) {
      throw new BadRequestException(
        '路径 agentId 与请求体 agentId 不一致，归属校验拒绝',
      );
    }
    const agent = await this.accessService.resolveActiveAgent(agentId);
    const { agentId: _dropped, ...payload } = dto;
    return this.withCall(agent, 'retain', () =>
      this.retainService.enqueueAsync({
        bankId: agent.bankId,
        ...payload,
      }),
    );
  }

  @Get('retain-status')
  async retainStatus(
    @Param('agentId') agentId: string,
    @Query('auditId') auditId: string,
  ): Promise<RetainStatusResult> {
    assertUuid(agentId, 'agentId');
    assertUuid(auditId, 'auditId');
    const agent = await this.accessService.resolveActiveAgent(agentId);
    return this.retainService.getStatus(agent.bankId, auditId);
  }

  @Post('recall')
  async recall(
    @Param('agentId') agentId: string,
    @Body() dto: OpenApiRecallDto,
  ): Promise<RecallResponse> {
    assertUuid(agentId, 'agentId');
    if (dto.agentId !== agentId) {
      throw new BadRequestException(
        '路径 agentId 与请求体 agentId 不一致，归属校验拒绝',
      );
    }
    const agent = await this.accessService.resolveActiveAgent(agentId);
    const { agentId: _dropped, ...payload } = dto;
    return this.withCall(agent, 'recall', () =>
      this.recallService.recall({ bankId: agent.bankId, ...payload }),
    );
  }

  /**
   * L1 阶段2：技能卡 trial 上报（同步处理、同步返回）。
   * 幂等：同 agentId+skillCardId+occurredAt 重复上报返回 duplicate，不重复计数。
   */
  @Post('skill-trial')
  async skillTrial(
    @Param('agentId') agentId: string,
    @Body() dto: SkillTrialDto,
  ): Promise<SkillTrialResult> {
    assertUuid(agentId, 'agentId');
    if (dto.agentId !== agentId) {
      throw new BadRequestException(
        '路径 agentId 与请求体 agentId 不一致，归属校验拒绝',
      );
    }
    const agent = await this.accessService.resolveActiveAgent(agentId);
    return this.withCall(agent, 'skill-trial', () =>
      this.skillLifecycleService.applyTrial(
        agent.bankId,
        dto.skillCardId,
        agentId,
        dto.outcome,
        dto.note,
        dto.occurredAt,
      ),
    );
  }

  /** v1.49.0：任务轨迹上报（同步受理，准入门拒收返回 rejected+reason，同 taskId 幂等） */
  @Post('episodes')
  async ingestEpisode(
    @Param('agentId') agentId: string,
    @Body() dto: OpenApiEpisodeDto,
  ): Promise<EpisodeIngestResult> {
    assertUuid(agentId, 'agentId');
    if (dto.agentId !== agentId) {
      throw new BadRequestException(
        '路径 agentId 与请求体 agentId 不一致，归属校验拒绝',
      );
    }
    const agent = await this.accessService.resolveActiveAgent(agentId);
    return this.withCall(agent, 'episodes', () =>
      this.episodeIngestService.ingest(agent.bankId, agentId, dto),
    );
  }

  /** M5：取回降级原文整存条目的全文 */
  @Get('content-ref')
  async contentRef(
    @Param('agentId') agentId: string,
    @Query() query: OpenApiContentRefDto,
  ): Promise<ContentRefFulltext> {
    assertUuid(agentId, 'agentId');
    const agent = await this.accessService.resolveActiveAgent(agentId);
    const ref = await loadContentRefFulltext(
      this.db,
      agent.bankId,
      query.refId,
    );
    if (!ref) throw new NotFoundException('内容引用不存在');
    return ref;
  }
}

/** 旧路径 tombstone：410 + 迁移指引，不进 docs/openapi.json */
@Controller('openapi/memory')
export class MemoryOpenApiLegacyController {
  @Post('retain')
  retainGone(): never {
    throw new GoneException(LEGACY_GONE_MESSAGE);
  }

  @Post('recall')
  recallGone(): never {
    throw new GoneException(LEGACY_GONE_MESSAGE);
  }

  @Post('skill-trial')
  skillTrialGone(): never {
    throw new GoneException(LEGACY_GONE_MESSAGE);
  }

  @Get('retain-status')
  retainStatusGone(): never {
    throw new GoneException(LEGACY_GONE_MESSAGE);
  }

  @Get('content-ref')
  contentRefGone(): never {
    throw new GoneException(LEGACY_GONE_MESSAGE);
  }
}

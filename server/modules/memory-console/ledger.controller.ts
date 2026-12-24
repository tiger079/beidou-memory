import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { NeedLogin } from '@server/platform/need-login.decorator';
import type {
  BeliefEventItem,
  ContentRefFulltext,
  ContentRefView,
  MetricsOverview,
  PageResult,
} from '@shared/api.interface';
import {
  BeliefEventsQueryDto,
  ContentRefDetailQueryDto,
  ContentRefsQueryDto,
  MetricsDaysQueryDto,
  OfflineDedupTriggerDto,
} from './dto/ledger.dto';
import { resolvePage } from './console-mappers';
import { LedgerService } from './ledger.service';
import { OpsService } from './ops.service';
import {
  OfflineDedupService,
  type OfflineDedupResult,
} from '../memory/offline-dedup.service';
import type { ContentRefGcResult } from '../memory/content-ref.shared';

/** M1/M2/M5 治理视图：计量概览、信念账本、内容引用（全部登录态） */
@NeedLogin()
@Controller('api/memory-console')
export class LedgerController {
  constructor(
    private readonly opsService: OpsService,
    private readonly ledgerService: LedgerService,
    private readonly offlineDedupService: OfflineDedupService,
  ) {}

  @Get('ops/metrics')
  async getMetrics(
    @Query() query: MetricsDaysQueryDto,
  ): Promise<MetricsOverview> {
    return this.opsService.getMetricsOverview(query.days ?? 7);
  }

  /** M3 离线去重合并：手动触发（周任务自动执行，此接口供控制台补跑） */
  @Post('ops/offline-dedup')
  async triggerOfflineDedup(
    @Body() dto: OfflineDedupTriggerDto,
  ): Promise<OfflineDedupResult> {
    return this.offlineDedupService.runForBank(dto.bankId);
  }

  @Get('belief-events')
  async listBeliefEvents(
    @Query() query: BeliefEventsQueryDto,
  ): Promise<PageResult<BeliefEventItem>> {
    const { page, pageSize } = resolvePage(query);
    return this.ledgerService.listBeliefEvents(query.bankId, page, pageSize);
  }

  @Get('content-refs')
  async listContentRefs(
    @Query() query: ContentRefsQueryDto,
  ): Promise<PageResult<ContentRefView>> {
    const { page, pageSize } = resolvePage(query);
    return this.ledgerService.listContentRefs(query.bankId, page, pageSize);
  }

  @Get('content-refs/:id')
  async getContentRef(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ContentRefDetailQueryDto,
  ): Promise<ContentRefFulltext> {
    return this.ledgerService.getContentRefFulltext(id, query.bankId);
  }

  /** M5 外挂原文回收：只删「无存活引用且超过 TTL」的行，不会删还有记忆行或存档指向的原文 */
  @Post('ops/content-refs-gc')
  async runContentRefsGc(): Promise<ContentRefGcResult> {
    return this.ledgerService.runContentRefsGc();
  }
}

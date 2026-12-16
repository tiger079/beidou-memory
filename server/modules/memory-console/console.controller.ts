import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { NeedLogin } from '@server/platform/need-login.decorator';
import { readUserId } from '@server/platform/platform.types';
import { isBankExportSection, isSpeaker } from '@shared/api.interface';
import type { Request } from 'express';
import type {
  AccessCard,
  AgentRecord,
  SkillCardActionResult,
  SkillCardRestoreResult,
  Bm25BackfillResult,
  EntitiesBackfillResult,
  SkillNetworkBackfillResult,
  ConsolidationRun,
  ConsolidationRunResult,
  DocumentJob,
  EmbeddingBackfillResult,
  EmbeddingRefreshResult,
  EntityListItem,
  Experience,
  MemoryGraphResponse,
  InvalidatedMemoryUnit,
  RestoreInvalidatedResult,
  MentalModel,
  MentalModelDryRunResult,
  ExtractPreviewResult,
  Observation,
  OpsOverview,
  PageResult,
  RelationEdge,
  RetainAudit,
  RetryDegradedResult,
  SkillCardStatus,
  SkillCardView,
  SkillCandidateView,
  SkillCandidateDecideResult,
  SkillEventItem,
  SourceTimelineResponse,
  WorldFact,
  ContradictionPairView,
  ContradictionResolveResult,
  ContradictionRunResult,
  EntityMergePreviewResult,
  EntityMergePreviewCluster,
  EntityMergeResult,
  EntityMergeDecisionItem,
  EntityMergeDecisionListResult,
  EntityMergeRestoreResult,
  LinkBuildResponse,
  BankExportResponse,
  CausalBackfillResult,
  LinkBuildRun,
  LinkStatsResponse,
} from '@shared/api.interface';
import { ConsolidationService } from '../memory/consolidation.service';
import { EntityMergeService } from './entity-merge.service';
import {
  EntityMergeDto,
  EntityMergePreviewDto,
  EntityMergeDetailDto,
  EntityMergeDismissDto,
  EntityMergeDecisionQueryDto,
  EntityMergeRestoreBankDto,
} from './dto/entity-merge.dto';
import { AgentsService } from './agents.service';
import { AuditService } from './audit.service';
import { ConsolidationViewService } from './consolidation-view.service';
import { resolvePage } from './console-mappers';
import { AuditListQueryDto, ListQueryDto } from './dto/list-query.dto';
import { CreateAgentDto, UpdateAgentDto } from './dto/agent.dto';
import { ConsolidateDto } from './dto/consolidate.dto';
import { CreateDocumentDto } from './dto/document.dto';
import { SourceTimelineQueryDto } from './dto/source-timeline.dto';
import { GraphQueryDto } from './dto/graph-query.dto';
import { CreateMentalModelDto } from './dto/mental-model.dto';
import { RefreshMentalModelDto } from './dto/refresh-mental-model.dto';
import { ExtractPreviewDto } from './dto/extract-preview.dto';
import { ExtractPreviewService } from './extract-preview.service';
import {
  BackfillEmbeddingsDto,
  RefreshEmbeddingsDto,
  BackfillObservationEntitiesDto,
  RetryDegradedDto,
} from './dto/ops.dto';
import {
  SkillCardActionDto,
  SkillCardFeedbackDto,
  SkillCardListQueryDto,
  SkillCardRestoreDto,
  SkillCardStatusCountsQueryDto,
  SkillEventListQueryDto,
} from './dto/skill-card.dto';
import { DocumentsService } from './documents.service';
import { EntitiesService } from './entities.service';
import { ExportService } from './export.service';
import { BankExportQueryDto } from './dto/export.dto';
import { GraphService } from './graph.service';
import { MentalModelsService } from './mental-models.service';
import { NetworksService } from './networks.service';
import { OpsService } from './ops.service';
import { SkillCardsService } from './skill-cards.service';
import { SkillCandidatesConsoleService } from './skill-candidates.service';
import { SkillAutogenService } from '../memory/skill-auto/skill-autogen.service';
import {
  SkillCandidateListQueryDto,
  SkillCandidateRejectDto,
  SkillCandidateDecideDto,
} from './dto/skill-candidate.dto';
import { SkillLifecycleService } from '../memory/skill-lifecycle.service';
import { ContradictionService } from '../memory/contradiction.service';
import { LinkBuilderService } from './link-builder.service';
import { LinkBuildDto, LinkStatsQueryDto } from './dto/link-builder.dto';
import { LinkIncrementalService } from '../memory/link-incremental.service';
import {
  ContradictionListQueryDto,
  ContradictionResolveDto,
  ContradictionScanDto,
} from './dto/contradiction.dto';

@Controller('api/memory')
export class ConsoleController {
  constructor(
    private readonly networksService: NetworksService,
    private readonly mentalModelsService: MentalModelsService,
    private readonly entitiesService: EntitiesService,
    private readonly graphService: GraphService,
    private readonly agentsService: AgentsService,
    private readonly auditService: AuditService,
    private readonly documentsService: DocumentsService,
    private readonly exportService: ExportService,
    private readonly opsService: OpsService,
    private readonly consolidationService: ConsolidationService,
    private readonly consolidationViewService: ConsolidationViewService,
    private readonly skillCardsService: SkillCardsService,
    private readonly skillCandidatesService: SkillCandidatesConsoleService,
    private readonly skillAutogenService: SkillAutogenService,
    private readonly skillLifecycleService: SkillLifecycleService,
    private readonly contradictionService: ContradictionService,
    private readonly entityMergeService: EntityMergeService,
    private readonly linkBuilderService: LinkBuilderService,
    private readonly linkIncrementalService: LinkIncrementalService,
    private readonly extractPreviewService: ExtractPreviewService,
  ) {}

  @Get('facts')
  async listFacts(@Query() query: ListQueryDto): Promise<PageResult<WorldFact>> {
    const { page, pageSize } = resolvePage(query);
    const rawSpeaker: string | undefined = query.speaker;
    return this.networksService.listFacts(
      query.bankId,
      page,
      pageSize,
      query.keyword,
      undefined,
      rawSpeaker !== undefined && isSpeaker(rawSpeaker)
        ? rawSpeaker
        : undefined,
    );
  }

  @Get('experiences')
  async listExperiences(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<Experience>> {
    const { page, pageSize } = resolvePage(query);
    const rawSpeaker: string | undefined = query.speaker;
    return this.networksService.listExperiences(
      query.bankId,
      page,
      pageSize,
      query.keyword,
      undefined,
      rawSpeaker !== undefined && isSpeaker(rawSpeaker)
        ? rawSpeaker
        : undefined,
    );
  }

  @Get('observations')
  async listObservations(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<Observation>> {
    const { page, pageSize } = resolvePage(query);
    const rawSpeaker: string | undefined = query.speaker;
    return this.networksService.listObservations(
      query.bankId,
      page,
      pageSize,
      query.keyword,
      undefined,
      rawSpeaker !== undefined && isSpeaker(rawSpeaker)
        ? rawSpeaker
        : undefined,
    );
  }

  @Get('mental-models')
  async listMentalModels(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<MentalModel>> {
    const { page, pageSize } = resolvePage(query);
    return this.mentalModelsService.list(
      query.bankId,
      page,
      pageSize,
      query.keyword,
    );
  }

  @NeedLogin()
  @Post('mental-models')
  async createMentalModel(
    @Body() dto: CreateMentalModelDto,
  ): Promise<MentalModel> {
    return this.mentalModelsService.create(dto.bankId, dto.question);
  }

  @NeedLogin()
  @Delete('mental-models/:id')
  async deleteMentalModel(@Param('id') id: string): Promise<void> {
    await this.mentalModelsService.remove(id);
  }

  @NeedLogin()
  @Post('mental-models/:id/refresh')
  async refreshMentalModel(
    @Param('id') id: string,
    @Body() dto: RefreshMentalModelDto,
  ): Promise<MentalModel | MentalModelDryRunResult> {
    if (dto.dryRun === true) {
      return this.mentalModelsService.refreshDryRun(id);
    }
    return this.mentalModelsService.refresh(id);
  }

  @NeedLogin()
  @Post('ops/extract-preview')
  async extractPreview(
    @Body() dto: ExtractPreviewDto,
  ): Promise<ExtractPreviewResult> {
    return this.extractPreviewService.preview(dto.bankId, dto.content);
  }

  @Get('entities')
  async listEntities(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<EntityListItem>> {
    const { page, pageSize } = resolvePage(query);
    return this.entitiesService.list(
      query.bankId,
      page,
      pageSize,
      query.keyword,
    );
  }

  @Get('relations')
  async listRelations(
    @Query() query: ListQueryDto,
  ): Promise<RelationEdge[]> {
    return this.entitiesService.listRelations(query.bankId);
  }

  @Get('graph')
  async getGraph(
    @Query() query: GraphQueryDto,
  ): Promise<MemoryGraphResponse> {
    return this.graphService.getGraph(
      query.bankId,
      query.withMemories !== false,
    );
  }

  @Get('export')
  async exportBank(
    @Query() query: BankExportQueryDto,
  ): Promise<BankExportResponse> {
    const sections = (query.sections ?? []).filter(isBankExportSection);
    return this.exportService.buildExport(query.bankId, sections);
  }

  @Get('agents')
  async listAgents(): Promise<AgentRecord[]> {
    return this.agentsService.list();
  }

  @NeedLogin()
  @Post('agents')
  async createAgent(@Body() dto: CreateAgentDto): Promise<AgentRecord> {
    return this.agentsService.create(dto);
  }

  @NeedLogin()
  @Patch('agents/:id')
  async updateAgent(
    @Param('id') id: string,
    @Body() dto: UpdateAgentDto,
  ): Promise<AgentRecord> {
    return this.agentsService.update(id, dto);
  }

  @Get('agents/:id/access-card')
  async getAccessCard(@Param('id') id: string): Promise<AccessCard> {
    return this.agentsService.getAccessCard(id);
  }

  @NeedLogin()
  @Delete('agents/:id')
  async deleteAgent(@Param('id') id: string): Promise<{ id: string }> {
    return this.agentsService.delete(id);
  }

  @Get('audit')
  async listAudit(
    @Query() query: AuditListQueryDto,
  ): Promise<PageResult<RetainAudit>> {
    const { page, pageSize } = resolvePage(query);
    return this.auditService.list(
      query.bankId,
      page,
      pageSize,
      query.status,
      {
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        channel: query.channel,
      },
    );
  }

  @Get('source-timeline')
  async sourceTimeline(
    @Query() query: SourceTimelineQueryDto,
  ): Promise<SourceTimelineResponse> {
    return this.auditService.timeline(query.bankId, query.source);
  }

  @NeedLogin()
  @Post('documents')
  async createDocument(
    @Body() dto: CreateDocumentDto,
  ): Promise<DocumentJob> {
    return this.documentsService.create(dto);
  }

  @Get('documents')
  async listDocuments(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<DocumentJob>> {
    const { page, pageSize } = resolvePage(query);
    return this.documentsService.list(query.bankId, page, pageSize);
  }

  @NeedLogin()
  @Post('ops/consolidate')
  async consolidate(
    @Body() dto: ConsolidateDto,
  ): Promise<ConsolidationRunResult> {
    return this.consolidationService.consolidate(dto.bankId, dto.limit, {
      incremental: dto.incremental,
    });
  }

  @Get('invalidated')
  async listInvalidated(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<InvalidatedMemoryUnit>> {
    const { page, pageSize } = resolvePage(query);
    return this.consolidationViewService.listInvalidated(
      query.bankId,
      page,
      pageSize,
    );
  }

  @Get('consolidation-runs')
  async listConsolidationRuns(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<ConsolidationRun>> {
    const { page, pageSize } = resolvePage(query);
    return this.consolidationViewService.listRuns(
      query.bankId,
      page,
      pageSize,
    );
  }

  /** v1.23.0 撤回存档还原：preimage 重插原行 + 描述符重建边 */
  @NeedLogin()
  @Post('invalidated/:id/restore')
  async restoreInvalidated(
    @Param('id') id: string,
  ): Promise<RestoreInvalidatedResult> {
    return this.consolidationViewService.restore(id);
  }

  /** L1 技能卡（阶段 1 只读）：列表 + 状态过滤/关键词搜索 */
  @Get('skill-cards')
  async listSkillCards(
    @Query() query: SkillCardListQueryDto,
  ): Promise<PageResult<SkillCardView>> {
    const { page, pageSize } = resolvePage(query);
    return this.skillCardsService.list(
      query.bankId,
      page,
      pageSize,
      query.status,
      query.keyword,
    );
  }

  /** L1 技能卡：各状态计数（页头部统计） */
  @Get('skill-cards/status-counts')
  async getSkillCardStatusCounts(
    @Query() query: SkillCardStatusCountsQueryDto,
  ): Promise<Record<SkillCardStatus, number>> {
    return this.skillCardsService.statusCounts(query.bankId);
  }

  /** L1 阶段2：控制台点赞/点踩（η ± etaDelta，同步返回新状态） */
  @NeedLogin()
  @Post('skill-cards/:id/feedback')
  async skillCardFeedback(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SkillCardFeedbackDto,
  ): Promise<SkillCardActionResult> {
    return this.skillLifecycleService.applyFeedback(
      dto.bankId,
      id,
      dto.direction,
    );
  }

  /** L1 阶段2：控制台手工归档 */
  @NeedLogin()
  @Post('skill-cards/:id/archive')
  async skillCardArchive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SkillCardActionDto,
  ): Promise<SkillCardActionResult> {
    return this.skillLifecycleService.manualArchive(dto.bankId, id);
  }

  /** L1 阶段2：控制台手工复健（仅 archived 卡） */
  @NeedLogin()
  @Post('skill-cards/:id/rehab')
  async skillCardRehab(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SkillCardActionDto,
  ): Promise<SkillCardActionResult> {
    return this.skillLifecycleService.manualRehab(dto.bankId, id);
  }

  /** v1.48.0：技能卡版本还原（还原到 contentHistory 指定版本，当前内容先存前像） */
  @NeedLogin()
  @Post('skill-cards/:id/restore')
  async skillCardRestore(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SkillCardRestoreDto,
  ): Promise<SkillCardRestoreResult> {
    return this.skillCardsService.restoreVersion(dto.bankId, id, dto.version);
  }

  /** L1 技能卡：事件时间线（只读，按 skill 归属 bank 隔离） */
  @Get('skill-cards/:id/events')
  async listSkillCardEvents(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SkillEventListQueryDto,
  ): Promise<PageResult<SkillEventItem>> {
    const { page, pageSize } = resolvePage(query);
    return this.skillCardsService.listEvents(
      query.bankId,
      id,
      page,
      pageSize,
    );
  }

  /** v1.49.0 技能卡自动生成：候选池列表（只读） */
  @Get('skill-candidates')
  async listSkillCandidates(
    @Query() query: SkillCandidateListQueryDto,
  ): Promise<PageResult<SkillCandidateView>> {
    const { page, pageSize } = resolvePage(query);
    return this.skillCandidatesService.list(query.bankId, query.status, page, pageSize);
  }

  /** v1.49.0 候选接受入库（复用 writeSkillCard 同名归并三层防护） */
  @NeedLogin()
  @Post('skill-candidates/:id/accept')
  async acceptSkillCandidate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SkillCandidateDecideDto,
    @Req() req: Request,
  ): Promise<SkillCandidateDecideResult> {
    return this.skillCandidatesService.accept(dto.bankId, id, readUserId(req));
  }

  /** v1.49.0 候选归并到指定旧卡（走既有融合链路） */
  @NeedLogin()
  @Post('skill-candidates/:id/merge')
  async mergeSkillCandidate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SkillCandidateDecideDto,
    @Req() req: Request,
  ): Promise<SkillCandidateDecideResult> {
    return this.skillCandidatesService.mergeTo(dto.bankId, id, dto.targetSkillId, readUserId(req));
  }

  /** v1.49.0 候选驳回（带原因，同指纹 30 天冷却） */
  @NeedLogin()
  @Post('skill-candidates/:id/reject')
  async rejectSkillCandidate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SkillCandidateRejectDto,
    @Req() req: Request,
  ): Promise<SkillCandidateDecideResult> {
    return this.skillCandidatesService.reject(dto.bankId, id, dto.reason, readUserId(req));
  }

  /** L5 一致性巡检：矛盾对列表（状态过滤，创建时间倒序） */
  @Get('contradictions')
  async listContradictions(
    @Query() query: ContradictionListQueryDto,
  ): Promise<PageResult<ContradictionPairView>> {
    const { page, pageSize } = resolvePage(query);
    return this.contradictionService.listPairs(
      query.bankId,
      query.status,
      page,
      pageSize,
    );
  }

  /** L5 人工裁决：keep_a/keep_b 写 belief_events supersede 账本，dismiss 仅标记 */
  @NeedLogin()
  @Post('contradictions/:id/resolve')
  async resolveContradiction(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ContradictionResolveDto,
  ): Promise<ContradictionResolveResult> {
    return this.contradictionService.resolve(
      id,
      dto.bankId,
      dto.action,
      readUserId(req),
    );
  }

  /** L5 手动触发单库矛盾巡检（预筛→LLM 判定→落库，同步返回成本路径计数） */
  @NeedLogin()
  @Post('ops/contradiction-scan')
  async triggerContradictionScan(
    @Body() dto: ContradictionScanDto,
  ): Promise<ContradictionRunResult> {
    return this.contradictionService.scanBank(dto.bankId);
  }

  /** v1.49.0 技能卡自动生成：手动触发单库扫描（mode=off 时零行为，与自动链路同一入口） */
  @NeedLogin()
  @Post('ops/skill-autogen-scan')
  async triggerSkillAutogenScan(
    @Body() dto: SkillCandidateListQueryDto,
  ): Promise<{ scanned: number; candidates: number }> {
    return this.skillAutogenService.scanBank(dto.bankId);
  }

  @Get('ops/overview')
  async getOpsOverview(): Promise<OpsOverview> {
    return this.opsService.getOverview();
  }

  @NeedLogin()
  @Post('ops/embeddings/backfill')
  async backfillEmbeddings(
    @Body() dto: BackfillEmbeddingsDto,
  ): Promise<EmbeddingBackfillResult> {
    return this.opsService.backfillEmbeddings(dto.batchSize ?? 100, dto.table);
  }

  @NeedLogin()
  @Post('ops/embeddings/refresh')
  async refreshEmbeddings(
    @Body() dto: RefreshEmbeddingsDto,
  ): Promise<EmbeddingRefreshResult> {
    return this.opsService.refreshEmbeddings(
      dto.table,
      dto.batchSize ?? 50,
      dto.afterId,
    );
  }

  @NeedLogin()
  @Post('ops/bm25/backfill')
  async backfillBm25(
    @Body() dto: BackfillEmbeddingsDto,
  ): Promise<Bm25BackfillResult> {
    return this.opsService.backfillBm25(dto.batchSize ?? 100, dto.table);
  }

  @NeedLogin()
  @Post('ops/entities-backfill')
  async backfillObservationEntities(
    @Body() dto: BackfillObservationEntitiesDto,
  ): Promise<EntitiesBackfillResult> {
    return this.opsService.backfillObservationEntities(
      dto.batchSize ?? 200,
      dto.table,
    );
  }

  @NeedLogin()
  @Post('ops/skill-network-backfill')
  async backfillSkillNetwork(): Promise<SkillNetworkBackfillResult> {
    return this.opsService.backfillSkillNetwork();
  }

  @NeedLogin()
  @Post('ops/entity-merge/preview')
  async previewEntityMerge(
    @Body() dto: EntityMergePreviewDto,
  ): Promise<EntityMergePreviewResult> {
    return this.entityMergeService.preview(dto.bankId);
  }

  @NeedLogin()
  @Post('ops/entity-merge')
  async mergeEntities(
    @Body() dto: EntityMergeDto,
    @Req() req: Request,
  ): Promise<EntityMergeResult> {
    return this.entityMergeService.merge(
      dto.bankId,
      dto.clusters,
      dto.reason,
      readUserId(req),
    );
  }

  /** 单簇证据对照 + 影响预估（按需取，preview 不聚合） */
  @NeedLogin()
  @Post('ops/entity-merge/detail')
  async entityMergeDetail(
    @Body() dto: EntityMergeDetailDto,
  ): Promise<EntityMergePreviewCluster> {
    return this.entityMergeService.clusterDetail(
      dto.bankId,
      dto.canonical,
      dto.variants,
    );
  }

  /** 人工裁决「不是同一个」：记留痕并从后续预览出队 */
  @NeedLogin()
  @Post('ops/entity-merge/dismiss')
  async dismissEntityMerge(
    @Body() dto: EntityMergeDismissDto,
    @Req() req: Request,
  ): Promise<EntityMergeDecisionItem> {
    return this.entityMergeService.dismiss(
      dto.bankId,
      dto.canonical,
      dto.variants,
      dto.reason,
      readUserId(req),
    );
  }

  /** 裁决留痕分页（已否决 / 已合并 / 已还原） */
  @NeedLogin()
  @Get('banks/:bankId/entity-merge-decisions')
  async listEntityMergeDecisions(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Query() query: EntityMergeDecisionQueryDto,
  ): Promise<EntityMergeDecisionListResult> {
    return this.entityMergeService.listDecisions(
      bankId,
      query.status,
      query.page ?? 1,
      query.pageSize ?? 20,
    );
  }

  /** 误合并还原：按前像重插变体行、改回引用 */
  @NeedLogin()
  @Post('entity-merge-decisions/:decisionId/restore')
  async restoreEntityMerge(
    @Param('decisionId', ParseUUIDPipe) decisionId: string,
    @Body() dto: EntityMergeRestoreBankDto,
  ): Promise<EntityMergeRestoreResult> {
    return this.entityMergeService.restore(dto.bankId, decisionId);
  }

  /** 记忆间链接层：分族异步构建（families 缺省四族，bankId 省略 = 全库，进度看 link-build-runs） */
  @NeedLogin()
  @Post('ops/link-build')
  async buildLinks(@Body() dto: LinkBuildDto): Promise<LinkBuildResponse> {
    return this.linkBuilderService.build(
      dto.bankId,
      dto.families,
      dto.mode ?? 'incremental',
      dto.confirmFull ?? false,
    );
  }

  /** v1.23.0 causedBy 存量回填：单库小范围（单次上限 500 条），幂等可重跑 */
  @NeedLogin()
  @Post('ops/causal-backfill')
  async backfillCausal(
    @Body() dto: LinkStatsQueryDto,
  ): Promise<CausalBackfillResult> {
    return this.linkIncrementalService.backfillCausalForBank(dto.bankId);
  }

  /** 记忆间链接层：族/谓语计数与链接密度 */
  @Get('link-stats')
  async getLinkStats(
    @Query() query: LinkStatsQueryDto,
  ): Promise<LinkStatsResponse> {
    return this.linkBuilderService.linkStats(query.bankId);
  }

  /** 记忆间链接层：逐族构造运行记录（含失败留痕） */
  @Get('link-build-runs')
  async listLinkBuildRuns(
    @Query() query: ListQueryDto,
  ): Promise<PageResult<LinkBuildRun>> {
    const { page, pageSize } = resolvePage(query);
    return this.linkBuilderService.listBuildRuns(query.bankId, page, pageSize);
  }

  @NeedLogin()
  @Post('audit/retry-degraded')
  async retryDegraded(
    @Body() dto: RetryDegradedDto,
  ): Promise<RetryDegradedResult> {
    return this.auditService.retryDegraded(dto.bankId);
  }
}

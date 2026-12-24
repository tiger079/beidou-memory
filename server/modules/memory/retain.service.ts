import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, eq, inArray, like, lt } from 'drizzle-orm';
import type {
  RetainEnqueueResult,
  RetainReq,
  RetainResult,
  RetainStatusResult,
} from '@shared/api.interface';
import { isSpeaker } from '@shared/api.interface';
import { retainAudit } from '@server/database/schema';
import { AiService } from './ai.service';
import type { ExtractedFact, ExtractedMemory } from './ai.service';
import {
  BankDispositionService,
  type BankDisposition,
} from './bank-disposition';
import { chunkText } from './chunk-text';
import { ConsolidationTriggerService } from './consolidation-trigger.service';
import { SkillAutogenTriggerService } from './skill-auto/skill-autogen-trigger.service';
import type { NewMemoryRef } from './link-edges.shared';
import { LinkIncrementalService } from './link-incremental.service';
import {
  acceptRetain,
  ASYNC_ENVELOPE_PREFIX,
  extractReturnedIds,
  INFLIGHT_STATUSES,
  parseAsyncEnvelope,
  pickOccurredAt,
  PROCESSING_TTL_MS,
  toOccurredAt,
  type AsyncRetainEnvelope,
  type RetainAcceptLogs,
  type RetainExecuteParams,
} from './retain/acceptance';
import {
  extractInChunks,
  retainDegraded,
  type DegradedChunkText,
  type DegradedStoreDeps,
} from './retain/degraded-path';
import { resolveEntities } from './retain/entity-resolution';
import { writeExtractedMemories } from './retain/extraction-write';
import { integrateObservations } from './retain/observation-integration';
import {
  attributeSpeakers,
  segmentsOf,
  singleSpeakerOf,
  type SpeakerAttribution,
} from './retain/speaker-attribution';
import {
  writeSkillCard,
  type SkillCardWriteDeps,
} from './retain/skill-card-write';
import { UsageMetricsService } from './usage-metrics.service';
import { readBoolEnv } from '@server/common/utils/env';

/** 输入超过该长度视为超长，进入分块折叠提取 */
const CHUNK_THRESHOLD = 3000;
/** 单块最大字符数（与降级重试共享同一上限） */
const CHUNK_MAX_CHARS = 2500;

/** 同步通道受理日志前缀（与异步通道文案区分，便于按通道排查） */
const SYNC_ACCEPT_LOGS: RetainAcceptLogs = {
  prior: 'content_hash 命中历史成功写入，幂等返回',
  inflight: 'content_hash 命中进行中请求，秒级幂等返回',
  race: '并发同内容写入命中在途唯一索引，幂等返回',
};

/** 异步受理通道日志前缀 */
const ASYNC_ACCEPT_LOGS: RetainAcceptLogs = {
  prior: '异步受理命中历史成功写入，幂等返回',
  inflight: '异步受理命中在途提取，幂等返回',
  race: '异步并发同内容受理命中在途唯一索引，幂等返回',
  accepted: '异步受理写入记忆',
};

@Injectable()
export class RetainService {
  private readonly logger = new Logger(RetainService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
    private readonly metricsService: UsageMetricsService,
    private readonly linkIncremental: LinkIncrementalService,
    private readonly dispositionService: BankDispositionService,
    private readonly consolidationTrigger: ConsolidationTriggerService,
    private readonly skillAutogenTrigger: SkillAutogenTriggerService,
  ) {}

  async retain(req: RetainReq): Promise<RetainResult> {
    const accepted = await acceptRetain(
      this.db,
      this.logger,
      req,
      () => '受理中',
      SYNC_ACCEPT_LOGS,
    );
    if (accepted.outcome !== 'accepted') {
      const duplicateResult: RetainResult = {
        auditId: accepted.auditId,
        degraded: false,
        duplicate: true,
        chunks: 1,
        extracted: { facts: [], experiences: [], entities: [], relations: [] },
      };
      // 分块续跑幂等：命中历史行时透出其审计 id，调用方据此判定本块已处理
      if (accepted.outcome === 'prior') {
        duplicateResult.priorAuditId = accepted.auditId;
      }
      if (accepted.outcome === 'inflight') duplicateResult.processing = true;
      return duplicateResult;
    }
    return this.executeExtraction(accepted.prepared, accepted.auditId);
  }

  /** 异步受理：只做校验、幂等判定与 processing 审计行落库，提取由后台排空任务完成 */
  async enqueueAsync(req: RetainReq): Promise<RetainEnqueueResult> {
    const accepted = await acceptRetain(
      this.db,
      this.logger,
      req,
      (prepared: RetainExecuteParams): string => {
        const envelope: AsyncRetainEnvelope = { mode: 'async', req: prepared };
        return JSON.stringify(envelope);
      },
      ASYNC_ACCEPT_LOGS,
    );
    if (accepted.outcome === 'accepted') {
      return { auditId: accepted.auditId, status: 'accepted' };
    }
    if (accepted.outcome === 'inflight') {
      return { auditId: accepted.auditId, status: 'duplicate_processing' };
    }
    return { auditId: accepted.auditId, status: 'duplicate' };
  }

  /** 后台排空：认领单条异步受理审计行并跑完整提取流程 */
  async drainOne(auditId: string): Promise<boolean> {
    const rows = await this.db
      .select({
        id: retainAudit.id,
        status: retainAudit.status,
        detail: retainAudit.detail,
      })
      .from(retainAudit)
      .where(eq(retainAudit.id, auditId))
      .limit(1);
    if (rows.length === 0) return false;
    if (rows[0].status !== 'processing') return false;
    const envelope = parseAsyncEnvelope(rows[0].detail);
    if (envelope === null) return false;
    // 刷新 updatedAt 作为认领时间戳，回收判龄以此为准（createdAt 是排队时间）
    const claimed = await this.db
      .update(retainAudit)
      .set({ status: 'extracting', updatedAt: new Date() })
      .where(
        and(
          eq(retainAudit.id, auditId),
          eq(retainAudit.status, 'processing'),
        ),
      )
      .returning({ id: retainAudit.id });
    if (claimed.length === 0) return false;
    this.logger.log(`后台排空开始提取 auditId=${auditId}`);
    try {
      await this.executeExtraction(envelope.req, auditId);
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await this.db
        .update(retainAudit)
        .set({
          status: 'failed',
          detail: `后台提取异常：${reason}`.slice(0, 500),
        })
        .where(
          and(
            eq(retainAudit.id, auditId),
            inArray(retainAudit.status, INFLIGHT_STATUSES),
          ),
        );
      this.logger.error(
        `后台提取异常 auditId=${auditId}`,
        error instanceof Error ? error.stack : String(error),
      );
      return true;
    }
  }

  /**
   * 回收卡死超 10 分钟的 extracting 异步行，回到待排空队列；
   * 返回被回收的审计行 id 列表，供触发侧逐条重新排空
   */
  async reclaimStaleExtracting(): Promise<string[]> {
    const cutoff = new Date(Date.now() - PROCESSING_TTL_MS);
    const reclaimed = await this.db
      .update(retainAudit)
      .set({ status: 'processing' })
      .where(
        and(
          eq(retainAudit.status, 'extracting'),
          lt(retainAudit.updatedAt, cutoff),
          like(retainAudit.detail, `${ASYNC_ENVELOPE_PREFIX}%`),
        ),
      )
      .returning({ id: retainAudit.id });
    const reclaimedIds: string[] = extractReturnedIds(reclaimed);
    if (reclaimedIds.length > 0) {
      this.logger.warn(`回收卡死后台提取 ${reclaimedIds.length} 条，重新入队`);
    }
    return reclaimedIds;
  }

  /** 异步写入进度查询（按 bank 隔离） */
  async getStatus(
    bankId: string,
    auditId: string,
  ): Promise<RetainStatusResult> {
    const rows = await this.db
      .select({
        id: retainAudit.id,
        status: retainAudit.status,
        detail: retainAudit.detail,
        createdAt: retainAudit.createdAt,
      })
      .from(retainAudit)
      .where(and(eq(retainAudit.id, auditId), eq(retainAudit.bankId, bankId)))
      .limit(1);
    if (rows.length === 0) {
      throw new NotFoundException('审计记录不存在');
    }
    const row = rows[0];
    const status: RetainStatusResult['status'] =
      row.status === 'ok' ||
      row.status === 'degraded' ||
      row.status === 'failed' ||
      row.status === 'extracting'
        ? row.status
        : 'processing';
    const detail =
      parseAsyncEnvelope(row.detail) !== null ? '排队等待后台提取' : row.detail;
    return {
      auditId: row.id,
      status,
      detail,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** 完整提取流程：AI 提取（含分块与降级）→ 写网络表 → 观察整合 → 审计收口 */
  private async executeExtraction(
    req: RetainExecuteParams,
    auditId: string,
  ): Promise<RetainResult> {
    if (req.skillCard !== undefined) {
      return writeSkillCard(this.skillCardDeps(), req, auditId);
    }
    const startedAt = Date.now();
    const disposition: BankDisposition = await this.dispositionService.resolve(
      req.bankId,
    );
    const fallbackOccurredAt = toOccurredAt(req.occurredAt);
    let extracted: ExtractedMemory;
    let degradedChunkTexts: DegradedChunkText[] = [];
    let chunkCount = 1;
    let foldDetail: string = '单块提取';
    const chunks: string[] =
      req.content.length > CHUNK_THRESHOLD
        ? chunkText(req.content, CHUNK_MAX_CHARS)
        : [req.content];
    chunkCount = chunks.length;
    const folded = await extractInChunks(
      { aiService: this.aiService, logger: this.logger },
      chunks,
      disposition,
      fallbackOccurredAt ? fallbackOccurredAt.toISOString().slice(0, 10) : undefined,
    );
    if (folded.merged === null) {
      return retainDegraded(
        this.degradedDeps(),
        req,
        req.content,
        fallbackOccurredAt,
        folded.lastError,
        chunkCount,
        auditId,
        startedAt,
      );
    }
    extracted = folded.merged;
    degradedChunkTexts = folded.degradedChunkTexts;
    // v1.94.0 归属：模型回传 → 字符区间定位 → 单说话人兜底，三级降级不猜
    const attribution: SpeakerAttribution = attributeSpeakers(
      extracted.facts,
      extracted.experiences,
      {
        defaultSpeaker: req.speaker ?? null,
        segments: segmentsOf(req.messages, req.content),
        text: req.content,
      },
    );
    extracted = { ...extracted, facts: attribution.facts };
    foldDetail =
      degradedChunkTexts.length > 0
        ? `${chunkCount === 1 ? '单块提取' : `分块 ${chunkCount} 提取`}，二分后仍有 ${degradedChunkTexts.length} 子块降级（原文转存 content_refs）`
        : chunkCount === 1
          ? '单块提取'
          : `分块 ${chunkCount} 提取`;
    if (attribution.invalid > 0) {
      foldDetail += `；speaker 非法落空 ${attribution.invalid} 条`;
    }

    // 请求级 occurredAt 为调用方显式声明的事件时间，优先级最高，覆盖提取时间
    const globalOccurredAt =
      fallbackOccurredAt !== null
        ? fallbackOccurredAt
        : pickOccurredAt(extracted.occurredAt, null);
    const validRelations = extracted.relations.filter(
      (r: { src: string; dst: string }) => r.src.length > 0 && r.dst.length > 0,
    );

    const factEntityNames: string[] = extracted.facts.flatMap(
      (fact: ExtractedFact): string[] => fact.entities,
    );
    const resolution = await resolveEntities(
      this.db,
      req.bankId,
      [...extracted.entities, ...factEntityNames],
      { autoMerge: readBoolEnv('ENTITY_AUTO_MERGE', false) },
    );
    const written = await writeExtractedMemories(this.db, {
      req,
      extracted,
      validRelations,
      resolution,
      degradedChunkTexts,
      fallbackOccurredAt,
      globalOccurredAt,
      experienceSpeakers: attribution.experienceSpeakers,
    });

    let integrationDetail: string | null = null;
    let integrationNewObservations: NewMemoryRef[] = [];
    if (req.skipIntegration === true) {
      integrationDetail = '迁移模式跳过观察整合';
    } else {
      try {
        integrationNewObservations = await integrateObservations(
          {
            db: this.db,
            logger: this.logger,
            aiService: this.aiService,
            dispositionService: this.dispositionService,
          },
          req.bankId,
          extracted.facts
            .map((fact: ExtractedFact, i: number) => ({
              content: fact.content,
              id: written.insertedFactIds[i] ?? '',
              occurredAt:
                (
                  fallbackOccurredAt !== null
                    ? fallbackOccurredAt
                    : pickOccurredAt(fact.occurredAt, globalOccurredAt)
                )?.toISOString() ?? '',
            }))
            .filter((f: { content: string; id: string }) => f.id !== ''),
          resolution.resolvedNames,
          singleSpeakerOf(
            attribution.facts.map((fact: ExtractedFact) =>
              isSpeaker(fact.speaker) ? fact.speaker : null,
            ),
            req.speaker ?? null,
          ),
          req.context ?? null,
          req.tags ?? [],
        );
      } catch (error) {
        integrationDetail = '观察整合失败';
        this.logger.warn(
          `观察整合失败: ${error instanceof Error ? error.stack : String(error)}`,
        );
      }
    }

    const detailParts: string[] = [foldDetail];
    if (written.degradedFactRefs.length > 0) {
      const chunkRefIds = written.degradedFactRefs
        .map((r: NewMemoryRef) => r.refId)
        .filter((id: string | undefined): id is string => id !== undefined);
      detailParts.push(
        `降级块可重试（${chunkRefIds.map((id: string) => `refId=${id}`).join(' ')}）`,
      );
    }
    if (integrationDetail) detailParts.push(integrationDetail);
    if (req.taskId) detailParts.push(`taskId=${req.taskId}`);

    const finalized = await this.db
      .update(retainAudit)
      .set({ status: 'ok', detail: detailParts.join('；').slice(0, 500) })
      .where(
        and(
          eq(retainAudit.id, auditId),
          inArray(retainAudit.status, INFLIGHT_STATUSES),
        ),
      )
      .returning({ id: retainAudit.id });
    if (finalized.length === 0) {
      this.logger.warn(
        `审计 ${auditId} 收口未生效（已被接替或状态已流转），跳过覆盖`,
      );
    }

    // M4 观测行：写入成功收口（旁路，不阻塞返回）
    void this.metricsService
      .recordObserve('retain_observe', {
        durationMs: Date.now() - startedAt,
        detail: `facts ${written.insertedFactIds.length} experiences ${extracted.experiences.length}`,
      })
      .catch(() => undefined);

    // v1.22.0 增量建边：本批次新建记忆（facts + experiences + 整合新观察）
    await this.buildIncrementalLinksSafely(req.bankId, [
      ...written.newMemoryRefs.filter((r: NewMemoryRef) => r.id !== ''),
      ...written.insertedExperienceRefs,
      ...written.degradedFactRefs,
      ...integrationNewObservations,
    ]);

    // v1.46.0 事件驱动巩固：写入收口后旁路触发（阈值/去重/失败隔离在触发器内）
    this.consolidationTrigger.maybeRun(req.bankId);
    // 阶段 3 T2：技能卡自动生成同样在写入收口后旁路触发（mode=off 为零行为）
    this.skillAutogenTrigger.maybeRun(req.bankId);

    return {
      auditId,
      degraded: false,
      chunks: chunkCount,
      extracted: {
        facts: extracted.facts.map((fact: ExtractedFact) => fact.content),
        experiences: extracted.experiences,
        entities: resolution.resolvedNames,
        relations: validRelations,
      },
    };
  }

  private skillCardDeps(): SkillCardWriteDeps {
    return {
      db: this.db,
      logger: this.logger,
      metricsService: this.metricsService,
      aiService: this.aiService,
      buildLinks: (bankId: string, refs: NewMemoryRef[]): Promise<void> =>
        this.buildIncrementalLinksSafely(bankId, refs),
    };
  }

  private degradedDeps(): DegradedStoreDeps {
    return {
      db: this.db,
      logger: this.logger,
      metricsService: this.metricsService,
      buildLinks: (bankId: string, refs: NewMemoryRef[]): Promise<void> =>
        this.buildIncrementalLinksSafely(bankId, refs),
    };
  }

  /**
   * 增量建边钩子（v1.22.0）：开关关闭时仅一次主键单行 SELECT 后返回；
   * 失败只 warn，绝不影响记忆写入结果。
   */
  private async buildIncrementalLinksSafely(
    bankId: string,
    refs: NewMemoryRef[],
  ): Promise<void> {
    if (refs.length === 0) return;
    try {
      // v1.23.0：causedBy → caused_by 边不受增量开关门控（单向存，幂等）
      const causalRefs = refs.filter(
        (ref: NewMemoryRef) =>
          Array.isArray(ref.causedBy) && ref.causedBy.length > 0,
      );
      if (causalRefs.length > 0) {
        const causalEdges = await this.linkIncremental.buildCausalEdges(
          bankId,
          causalRefs,
        );
        if (causalEdges > 0) {
          this.logger.log(
            `因果接线：库 ${bankId} 新建 caused_by 边 ${causalEdges} 条`,
          );
        }
      }
      const config = await this.linkIncremental.resolveConfig(bankId);
      if (!config.enabled) return;
      const summary = await this.linkIncremental.buildForNewMemories(
        bankId,
        refs,
        config,
      );
      this.logger.log(
        `增量建边：库 ${bankId} 新记忆 ${refs.length} 条 → ` +
          `temporal ${summary.temporalEdges} / semantic ${summary.semanticEdges}` +
          `（embedding 未就绪跳过 ${summary.skippedNoEmbedding}，` +
          `无阈值跳过 ${summary.skippedNoThreshold}）`,
      );
    } catch (error) {
      this.logger.warn(
        `增量建边失败（不影响记忆写入）：${
          error instanceof Error ? error.stack : String(error)
        }`,
      );
    }
  }
}

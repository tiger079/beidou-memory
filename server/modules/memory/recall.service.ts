import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { estimateTokens } from './usage-metrics.service';
import type {
  ChannelResult,
  MemoryItem,
  RecallReq,
  RecallResponse,
  RecallTrace,
  RerankItem,
  RrfEntry,
} from '@shared/api.interface';
import { isSkillCardStatus } from '@shared/api.interface';
import {
  banks,
  beliefEvents,
  experiences,
  observations,
  skillCards,
  worldFacts,
} from '@server/database/schema';
import { AiService, coerceStringArray } from './ai.service';
import { EmbeddingHelperService } from '../ai-providers/embedding-helper.service';
import { UsageMetricsService } from './usage-metrics.service';
import { getSkillLifecycleParams } from './skill-lifecycle.config';
import {
  jsonbArrayIntersectsSql,
  loadAbsorptionPairs,
  type AbsorptionPair,
} from './skill-source.shared';
import { keywordChannel } from './recall/channel-keyword';
import { entityChannelWithTimeout } from './recall/channel-entity';
import { timeChannel } from './recall/channel-temporal';
import { vectorChannel } from './recall/channel-vector';
import { bm25Channel } from './recall/channel-bm25';
import { graphChannelWithTimeout } from './recall/channel-graph';
import { fuseChannels } from './recall/fusion';
import { graphSignalConfigFromEnv } from './recall/graph-signals';
import {
  applyRecencyAdjustment,
  applyRerankOrder,
  applyTokenBudget,
  buildMemoryItems,
  buildRerankCandidateText,
  dedupEntries,
  diversifyBySource,
  filterAbsorbedFacts,
  DEDUP_CANDIDATE_LIMIT,
} from './recall/post-process';
import { fetchRowMeta } from './recall/row-meta';
import {
  filterChannels,
  parseRecallFilter,
  type RecallFilter,
} from './recall/filter';
import type { MemoryRowData } from './recall/recall.shared';

const RRF_LIMIT_DEFAULT = 100;
/** 开启重排时放宽融合候选，给重排器更多候选（对齐官方重排前预算思路） */
const RRF_LIMIT_RERANK = 100;

@Injectable()
export class RecallService {
  private readonly logger = new Logger(RecallService.name);
  /** 进程内重排失败累计（降级上报，S3） */
  private rerankFailCount = 0;

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
    private readonly metricsService: UsageMetricsService,
    private readonly embeddingHelper: EmbeddingHelperService,
  ) {}

  async recall(req: RecallReq): Promise<RecallResponse> {
    const startedAt = Date.now();
    const tokenBudget = req.tokenBudget ?? 2000;
    const bankIds = await this.resolveBankIds(req.bankId);
    const rerankRequested = req.rerank === true;
    const flags = await this.resolveRecallFlags(req);

    // 查询向量只算一次，向量路与实体语义种子共享；失败静默为空由各路自行降级
    const queryEmbeddingPromise: Promise<string | null> = this.embedText(
      req.query,
    ).catch(() => null);

    let entityDegraded = false;
    const [keywordResult, entityResult, timeResult, vectorResult, bm25Result] =
      await Promise.all([
        keywordChannel(this.db, bankIds, req.query),
        entityChannelWithTimeout(
          this.db,
          this.logger,
          req.bankId,
          bankIds,
          req.query,
          queryEmbeddingPromise,
        ).then((r: { result: ChannelResult; degraded: boolean }) => {
          entityDegraded = r.degraded;
          return r.result;
        }),
        timeChannel(this.db, bankIds, req.query),
        vectorChannel(this.db, this.logger, bankIds, queryEmbeddingPromise),
        bm25Channel(this.db, this.logger, bankIds, req.query),
      ]);
    const baseChannels: ChannelResult[] = [
      keywordResult,
      entityResult,
      timeResult,
      vectorResult,
      bm25Result,
    ];
    // 第六路 graph：沿 memory_links 链接从基础五路命中种子一跳扩散（库级开关，默认关）
    let graphDegraded = false;
    const graphResult = flags.graph
      ? await graphChannelWithTimeout(
          this.db,
          this.logger,
          bankIds,
          baseChannels,
        ).then((r: { result: ChannelResult; degraded: boolean }) => {
          graphDegraded = r.degraded;
          return r.result;
        })
      : null;
    const channelsRaw: ChannelResult[] =
      graphResult === null ? baseChannels : [...baseChannels, graphResult];

    // 行元信息前移：既供 speaker/tags 过滤，也供后续重排/预算/输出复用（不重复查）
    const metaById = new Map<string, MemoryRowData>();
    const hitIds: string[] = [
      ...new Set(
        channelsRaw.flatMap((channel: ChannelResult) =>
          channel.hits.map((hit) => hit.id),
        ),
      ),
    ];
    if (hitIds.length > 0) {
      const metaRows: MemoryRowData[] = await fetchRowMeta(this.db, hitIds);
      for (const row of metaRows) {
        metaById.set(row.id, row);
      }
    }

    // v1.94.0 说话人/标签过滤：候选期在通道出口剔除，被剔条目不留痕也不占名额
    const recallFilter: RecallFilter | null = parseRecallFilter(req);
    let channels: ChannelResult[] = channelsRaw;
    let filterDropped = 0;
    if (recallFilter !== null) {
      const filtered = filterChannels(channelsRaw, metaById, recallFilter);
      channels = filtered.channels;
      filterDropped = filtered.dropped;
      if (filterDropped > 0) {
        this.logger.log(
          `召回过滤：speakers=${recallFilter.speakers.join('|') || '-'} ` +
            `tags=${recallFilter.tags.join('|') || '-'} 剔除 ${filterDropped} 条候选`,
        );
      }
    }

    let rrf = fuseChannels(
      channels,
      rerankRequested ? RRF_LIMIT_RERANK : RRF_LIMIT_DEFAULT,
      req.networks,
      { graph: graphSignalConfigFromEnv().rrfWeight },
    );

    let rerankApplied = false;
    let rerankDegraded = false;
    let rerank: RerankItem[] | null = null;
    let ordered = rrf;

    // M1 相关度门槛：重排开启且 gate 开启时，若全部 RRF 候选的归一化分数
    // 都低于阈值，跳过 LLM 重排省一次插件调用（结果不静默丢弃，全部显式标记）
    let gateSkipped = false;
    if (rerankRequested && rrf.length > 0 && flags.gateEnabled) {
      const maxScore = rrf.reduce(
        (max: number, e: RrfEntry) => Math.max(max, e.score),
        0,
      );
      if (maxScore < flags.gateMinScore) {
        gateSkipped = true;
        void this.metricsService
          .recordThresholdSkipped(
            `bank=${req.bankId} 候选${rrf.length}条最高分${maxScore.toFixed(3)}低于阈值${flags.gateMinScore}，跳过重排`,
          )
          .catch(() => undefined);
      }
    }

    if (rerankRequested && rrf.length > 0 && !gateSkipped) {
      try {
        const candidateText = buildRerankCandidateText(rrf, metaById);
        const ranked = await this.aiService.rerank(req.query, candidateText);
        if (ranked.length > 0) {
          rerankApplied = true;
          const applied = applyRerankOrder(rrf, ranked, flags.prune);
          ordered = applied.ordered;
          rerank = applied.rerank;
        }
      } catch (error) {
        this.rerankFailCount += 1;
        rerankDegraded = true;
        this.logger.warn(
          `重排插件调用失败，降级返回融合序（累计失败 ${this.rerankFailCount} 次）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    // 重排开启时信任 LLM 顺序（候选输入已注入日期，时序由模型权衡）；
    // 未重排时用 recency 乘性因子微调 RRF 顺序，让新近记忆适度上浮
    if (!rerankApplied) {
      ordered = applyRecencyAdjustment(ordered, metaById);
    }

    // 去重（对齐官方 dedup）：LLM 识别近似重复候选，仅保留排名更高者；
    // 吸收对豁免（v1.37.2）：「事实+吸收它的观察」是互补不是重复，
    // LLM 误判时双侧保留；豁免集查询失败只 warn，降级为无豁免不阻断去重
    if (flags.dedup && ordered.length > 1) {
      let absorptionPairs: AbsorptionPair[] = [];
      try {
        absorptionPairs = await loadAbsorptionPairs(
          this.db,
          bankIds,
          ordered.slice(0, DEDUP_CANDIDATE_LIMIT).map((e: RrfEntry) => e.id),
        );
      } catch (error) {
        this.logger.warn(
          `吸收对查询失败，去重降级为无豁免: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      ordered = await dedupEntries(
        ordered,
        (lines: string) => this.aiService.dedup(lines),
        this.logger,
        absorptionPairs,
      );
    }

    // 偏好观察（对齐官方 prefer_observations）：
    // 已被观察吸收（source_ids 引用）的原始事实从候选中剔除
    if (flags.preferObservations) {
      ordered = await filterAbsorbedFacts(this.db, bankIds, ordered, rrf);
    }

    // L1 技能桶：技能卡来源记忆单独成桶（桶内沿用 maxPerSource=3），
    // 防止技能簇挤占事实槽位
    const skillSourceMap = await this.loadSkillSourceMap(
      bankIds,
      rrf.map((e: RrfEntry) => e.id),
    );

    // L1 技能门控（阶段 2，默认关闭）：开启后技能卡来源条目仅当
    // status∈(candidate,active) 且 η≥minEtaForRetrieval 才可返回，archived 永不返回；
    // 非技能记忆不受影响，被剔除条目不占用 token 预算
    if (flags.skillGate) {
      const minEta = getSkillLifecycleParams().minEtaForRetrieval;
      const droppedIds = new Set<string>();
      for (const row of metaById.values()) {
        const card = skillSourceMap.get(row.id);
        if (card === undefined) continue;
        const eligible =
          (card.status === 'candidate' || card.status === 'active') &&
          card.eta >= minEta;
        if (!eligible) droppedIds.add(row.id);
      }
      if (droppedIds.size > 0) {
        const before = ordered.length;
        ordered = ordered.filter(
          (e: RrfEntry) => !droppedIds.has(e.id),
        );
        this.logger.log(
          `L1 技能门控生效：剔除 ${before - ordered.length} 条不达标技能卡条目`,
        );
      }
    }
    for (const row of metaById.values()) {
      const card = skillSourceMap.get(row.id);
      if (card !== undefined) {
        row.diversityKey = `skill:${card.id}`;
      }
    }

    // 会话多样性（S1）：作用于最终输出序（重排/去重/偏好之后），
    // 同一来源超过上限的条目顺延尾部，防止单会话霸榜
    ordered = diversifyBySource(ordered, metaById);

    // 对齐官方 fact_budget：按排名顺序整条吃预算，首条放不下即停止扫描；
    // 一条都放不下时保底首条按预算裁剪正文（clipped），短到无法裁剪才整条超发
    const {
      kept,
      usedTokens,
      truncated,
      itemLimitHit,
      budgetExceeded,
      clipped,
      skippedByBudget,
    } = applyTokenBudget(ordered, tokenBudget);

    const { items, lowMarked } = buildMemoryItems(kept, metaById, {
      gateSkipped,
      rerankApplied,
      gateEnabled: flags.gateEnabled,
      gateMinScore: flags.gateMinScore,
    });

    // M2 信念账本回填：批量查最新事件，被取代条目带出取代者与时间
    await this.backfillSuperseded(items);

    // L1 技能卡透出：命中技能卡来源记忆的条目带出 category/eta/status/skillCardId
    this.annotateSkillCards(skillSourceMap, items);

    // v1.43.0 观察源事实回捞（对齐官方 include_source_facts）：
    // 独立 token 预算，不占主预算；超出丢弃尾部源事实，不影响主结果
    let sourceFactsTruncated = false;
    if (req.includeSourceFacts === true) {
      sourceFactsTruncated = await this.backfillSourceFacts(
        items,
        bankIds,
        req.sourceFactsTokenBudget ?? 2000,
      );
    }

    const trace: RecallTrace = {
      channels,
      rrf,
      rerankApplied,
      rerankDegraded,
      entityDegraded,
      graphDegraded,
      rerank,
      tokenBudget,
      usedTokens,
      truncated,
      itemLimitHit,
      budgetExceeded,
      clipped,
      skippedByBudget,
      sourceFactsTruncated,
      filterDropped: filterDropped > 0 ? filterDropped : undefined,
    };

    // M4 观测行：recall 主流程总耗时与摘要（旁路，不阻塞返回）
    void this.metricsService
      .recordObserve('recall_observe', {
        durationMs: Date.now() - startedAt,
        detail: `keyword空=${keywordResult.hits.length === 0} 重排=${rerankApplied} 低分标记${lowMarked}条`,
      })
      .catch(() => undefined);

    return { items, trace };
  }

  /** M2：按 oldId 批量查最新信念事件，回填 supersededBy/supersededAt（无 N+1） */
  /** 观察条目按 source_ids 批量回捐源事实（事实/经验两表，无 N+1）；返回是否因预算丢弃过源事实 */
  private async backfillSourceFacts(
    items: MemoryItem[],
    bankIds: string[],
    tokenBudget: number,
  ): Promise<boolean> {
    const obsItems = items.filter(
      (item: MemoryItem): boolean => item.network === 'observation',
    );
    if (obsItems.length === 0) return false;
    const obsIds = obsItems.map((item: MemoryItem) => item.id);
    const obsRows = await this.db
      .select({ id: observations.id, sourceIds: observations.sourceIds })
      .from(observations)
      .where(
        and(
          inArray(observations.id, obsIds),
          inArray(observations.bankId, bankIds),
        ),
      );
    const sourceIdsByObs = new Map<string, string[]>();
    const allSourceIds = new Set<string>();
    for (const row of obsRows) {
      const ids: string[] = Array.isArray(row.sourceIds)
        ? row.sourceIds.filter(
            (v: unknown): v is string => typeof v === 'string',
          )
        : [];
      sourceIdsByObs.set(row.id, ids);
      for (const id of ids) allSourceIds.add(id);
    }
    if (allSourceIds.size === 0) return false;
    const sourceIdList = [...allSourceIds];
    const [factRows, expRows] = await Promise.all([
      this.db
        .select({
          id: worldFacts.id,
          content: worldFacts.content,
          occurredAt: worldFacts.occurredAt,
        })
        .from(worldFacts)
        .where(
          and(
            inArray(worldFacts.id, sourceIdList),
            inArray(worldFacts.bankId, bankIds),
          ),
        ),
      this.db
        .select({
          id: experiences.id,
          content: experiences.content,
          occurredAt: experiences.occurredAt,
        })
        .from(experiences)
        .where(
          and(
            inArray(experiences.id, sourceIdList),
            inArray(experiences.bankId, bankIds),
          ),
        ),
    ]);
    const byId = new Map<
      string,
      { content: string; occurredAt: string | null }
    >();
    for (const row of [...factRows, ...expRows]) {
      byId.set(row.id, {
        content: row.content,
        occurredAt: row.occurredAt ? row.occurredAt.toISOString() : null,
      });
    }
    let used = 0;
    let truncated = false;
    for (const item of obsItems) {
      const ids = sourceIdsByObs.get(item.id) ?? [];
      const facts: NonNullable<MemoryItem['sourceFacts']> = [];
      for (const id of ids) {
        const row = byId.get(id);
        if (row === undefined) continue;
        const cost = estimateTokens(row.content);
        if (used + cost > tokenBudget) {
          truncated = true;
          continue;
        }
        used += cost;
        facts.push({ id, content: row.content, occurredAt: row.occurredAt });
      }
      if (facts.length > 0) item.sourceFacts = facts;
    }
    return truncated;
  }

  private async backfillSuperseded(items: MemoryItem[]): Promise<void> {
    if (items.length === 0) return;
    try {
      const rows = await this.db
        .select({
          oldId: beliefEvents.oldId,
          eventType: beliefEvents.eventType,
          newId: beliefEvents.newId,
          createdAt: beliefEvents.createdAt,
        })
        .from(beliefEvents)
        .where(
          inArray(
            beliefEvents.oldId,
            items.map((item: MemoryItem) => item.id),
          ),
        )
        .orderBy(desc(beliefEvents.createdAt));
      const latestByOldId = new Map<
        string,
        { eventType: string; newId: string | null; createdAt: Date }
      >();
      for (const row of rows) {
        if (row.oldId === null) continue;
        if (!latestByOldId.has(row.oldId)) latestByOldId.set(row.oldId, row);
      }
      for (const item of items) {
        const event = latestByOldId.get(item.id);
        if (event === undefined) continue;
        if (event.eventType === 'supersede') {
          item.supersededBy = event.newId;
          item.supersededAt = event.createdAt.toISOString();
        }
      }
    } catch (error) {
      this.logger.warn(
        `信念账本回填失败（不阻断召回）: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** L1 技能来源映射：source_memory_id → 卡摘要（id/eta/status） */
  private async loadSkillSourceMap(
    bankIds: string[],
    candidateIds: string[],
  ): Promise<Map<string, { id: string; eta: number; status: string }>> {
    const bySource = new Map<
      string,
      { id: string; eta: number; status: string }
    >();
    if (bankIds.length === 0 || candidateIds.length === 0) return bySource;
    try {
      const rows = await this.db
        .select({
          id: skillCards.id,
          sourceMemoryIds: skillCards.sourceMemoryIds,
          eta: skillCards.eta,
          status: skillCards.status,
        })
        .from(skillCards)
        .where(
          and(
            inArray(skillCards.bankId, bankIds),
            jsonbArrayIntersectsSql(skillCards.sourceMemoryIds, candidateIds),
          ),
        );
      for (const row of rows) {
        for (const src of coerceStringArray(row.sourceMemoryIds)) {
          if (!bySource.has(src)) {
            bySource.set(src, {
              id: row.id,
              eta: row.eta,
              status: row.status,
            });
          }
        }
      }
    } catch (error) {
      this.logger.warn(
        `技能卡映射加载失败（不阻断召回）: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    return bySource;
  }

  /**
   * L1 技能卡透出（阶段 1 仅标注，不参与过滤/排序）：
   * world_fact 条目命中某张卡的 source_memory_ids 时带出卡 id 与状态
   */
  private annotateSkillCards(
    bySource: Map<string, { id: string; eta: number; status: string }>,
    items: MemoryItem[],
  ): void {
    for (const item of items) {
      if (item.network !== 'world_fact') continue;
      const card = bySource.get(item.id);
      if (card === undefined) continue;
      item.category = 'skill';
      item.eta = card.eta;
      item.status = isSkillCardStatus(card.status)
        ? card.status
        : 'candidate';
      item.skillCardId = card.id;
    }
  }

  /** 召回开关三级解析：请求参数 > bank 配置 > 全局默认 */
  private async resolveRecallFlags(
    req: RecallReq,
  ): Promise<{
    prune: boolean;
    dedup: boolean;
    preferObservations: boolean;
    gateEnabled: boolean;
    gateMinScore: number;
    skillGate: boolean;
    graph: boolean;
  }> {
    const rows = await this.db
      .select({
        recallPruneEnabled: banks.recallPruneEnabled,
        recallDedupEnabled: banks.recallDedupEnabled,
        preferObservations: banks.preferObservations,
        recallGateEnabled: banks.recallGateEnabled,
        recallMinScore: banks.recallMinScore,
        recallSkillGateEnabled: banks.recallSkillGateEnabled,
        recallGraphEnabled: banks.recallGraphEnabled,
      })
      .from(banks)
      .where(eq(banks.id, req.bankId));
    const bank = rows[0];
    return {
      prune: req.prune ?? bank?.recallPruneEnabled ?? true,
      dedup: req.dedup ?? bank?.recallDedupEnabled ?? true,
      preferObservations:
        req.preferObservations ?? bank?.preferObservations ?? false,
      gateEnabled: bank?.recallGateEnabled ?? true,
      gateMinScore: bank?.recallMinScore ?? 0.35,
      skillGate: bank?.recallSkillGateEnabled ?? false,
      graph: bank?.recallGraphEnabled ?? false,
    };
  }

  private async resolveBankIds(bankId: string): Promise<string[]> {
    const sharedRows = await this.db
      .select({ id: banks.id })
      .from(banks)
      .where(eq(banks.isShared, true));
    return [
      bankId,
      ...sharedRows
        .map((b: { id: string }) => b.id)
        .filter((id: string) => id !== bankId),
    ];
  }

  private async embedText(text: string): Promise<string | null> {
    const value = await this.embeddingHelper.embedTextAsVectorString(text);
    if (!value) {
      this.logger.warn(`embedText 返回空，textLength=${text.length}`);
      return null;
    }
    return value;
  }
}

import { Inject, Injectable } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  and,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNull,
  max,
  sql,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  agents,
  banks,
  entities,
  experiences,
  mentalModels,
  observations,
  retainAudit,
  skillCandidates,
  skillCards,
  skillEvents,
  taskEpisodes,
  usageMetrics,
  worldFacts,
} from '@server/database/schema';
import type {
  BankUsage,
  Bm25BackfillResult,
  EmbeddingBackfillResult,
  EmbeddingRefreshResult,
  EmbeddingTable,
  EntitiesBackfillResult,
  MetricPhase,
  MetricsOverview,
  MetricsPhaseRow,
  RetainQueueHealth,
  OpsOverview,
  SkillAutogenStats,
  SkillCardStatus,
  SkillNetworkBackfillResult,
  SkillTrialStats,
} from '@shared/api.interface';
import { METRIC_PHASES } from '@shared/api.interface';
import { EmbeddingHelperService } from '../ai-providers/embedding-helper.service';
import { bm25TermsOf } from '../memory/bm25-tokenize';
import { coerceStringArray } from '../memory/ai.service';
import { filterEntitiesInText } from '../memory/entity-tag';
import { shanghaiWeekStart } from '../memory/memory-primitives';
import { tagSkillCardNetwork } from '../memory/skill-network';
import { ContradictionService } from '../memory/contradiction.service';
import { toIsoOrNull } from './serialize.util';
import { readIntEnv } from '@server/common/utils/env';

/** 实体回填单次请求最大扫描行数（与 bm25 回填同档）：
 * 量数万行同步排空会超前端 300s 超时，剩余量由 remaining 字段回传供再次触发。
 * 可用 ENTITY_BACKFILL_MAX_ROWS 调整（默认 5000） */
const ENTITY_BACKFILL_MAX_ROWS_DEFAULT = 5000;
const entityBackfillMaxRows = (): number =>
  readIntEnv('ENTITY_BACKFILL_MAX_ROWS', ENTITY_BACKFILL_MAX_ROWS_DEFAULT);

@Injectable()
export class OpsService {
  constructor(
    private readonly contradictionService: ContradictionService,
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly embeddingHelper: EmbeddingHelperService,
  ) {}

  async backfillEmbeddings(
    batchSize: number,
    table?: EmbeddingTable,
  ): Promise<EmbeddingBackfillResult> {
    if (!table || table === 'world_facts') {
      await this.embeddingHelper.backfillTable('world_facts', batchSize);
    }
    if (!table || table === 'experiences') {
      await this.embeddingHelper.backfillTable('experiences', batchSize);
    }
    if (!table || table === 'observations') {
      await this.embeddingHelper.backfillTable('observations', batchSize);
    }

    const [factMissing] = await this.db
      .select({ count: count() })
      .from(worldFacts)
      .where(sql`embedding IS NULL AND nullif(trim(content), '') IS NOT NULL`);
    const [expMissing] = await this.db
      .select({ count: count() })
      .from(experiences)
      .where(sql`embedding IS NULL AND nullif(trim(content), '') IS NOT NULL`);
    const [obsMissing] = await this.db
      .select({ count: count() })
      .from(observations)
      .where(sql`embedding IS NULL AND nullif(trim(statement), '') IS NOT NULL`);

    return {
      worldFacts: factMissing?.count ?? 0,
      experiences: expMissing?.count ?? 0,
      observations: obsMissing?.count ?? 0,
    };
  }

  /** 向量升级重生成（v1.37.0）：单表一批，游标推进由调用方携带 lastId */
  async refreshEmbeddings(
    table: EmbeddingTable,
    batchSize: number,
    afterId?: string,
  ): Promise<EmbeddingRefreshResult> {
    const outcome = await this.embeddingHelper.refreshTable(
      table,
      batchSize,
      afterId,
    );
    return {
      refreshed: outcome.refreshed,
      remaining: outcome.remaining,
      lastId: outcome.lastId,
    };
  }

  async backfillBm25(
    batchSize: number,
    table?: EmbeddingTable,
  ): Promise<Bm25BackfillResult> {
    if (!table || table === 'world_facts') {
      await this.backfillBm25Rows(
        worldFacts,
        worldFacts.content,
        batchSize,
      );
    }
    if (!table || table === 'experiences') {
      await this.backfillBm25Rows(
        experiences,
        experiences.content,
        batchSize,
      );
    }
    if (!table || table === 'observations') {
      await this.backfillBm25Rows(
        observations,
        observations.statement,
        batchSize,
      );
    }

    const [factMissing] = await this.db
      .select({ count: count() })
      .from(worldFacts)
      .where(sql`bm25_terms IS NULL AND nullif(trim(content), '') IS NOT NULL`);
    const [expMissing] = await this.db
      .select({ count: count() })
      .from(experiences)
      .where(sql`bm25_terms IS NULL AND nullif(trim(content), '') IS NOT NULL`);
    const [obsMissing] = await this.db
      .select({ count: count() })
      .from(observations)
      .where(sql`bm25_terms IS NULL AND nullif(trim(statement), '') IS NOT NULL`);

    return {
      worldFacts: factMissing?.count ?? 0,
      experiences: expMissing?.count ?? 0,
      observations: obsMissing?.count ?? 0,
    };
  }

  async backfillObservationEntities(
    batchSize: number,
    table?: 'observations' | 'world_facts' | 'experiences',
  ): Promise<EntitiesBackfillResult> {
    if (table === 'world_facts' || table === 'experiences') {
      return this.retagFactEntities(batchSize, table);
    }
    let scanned: number = 0;
    let tagged: number = 0;
    const maxRows = entityBackfillMaxRows();
    const entityRowsByBank = new Map<
      string,
      { name: string; aliases: unknown }[]
    >();
    for (;;) {
      if (scanned >= maxRows) break;
      const rows = await this.db
        .select({
          id: observations.id,
          bankId: observations.bankId,
          statement: observations.statement,
          sourceIds: observations.sourceIds,
        })
        .from(observations)
        .where(isNull(observations.entitiesBackfilledAt))
        .orderBy(asc(observations.id))
        .limit(Math.min(batchSize, maxRows - scanned));
      if (rows.length === 0) break;

      const bankIds: string[] = [
        ...new Set(rows.map((r: { bankId: string }) => r.bankId)),
      ];
      for (const bankId of bankIds) {
        if (entityRowsByBank.has(bankId)) continue;
        const entityRows = await this.db
          .select({ name: entities.name, aliases: entities.aliases })
          .from(entities)
          .where(eq(entities.bankId, bankId));
        entityRowsByBank.set(bankId, entityRows);
      }

      const allSourceIds: string[] = [
        ...new Set(
          rows.flatMap((r: { sourceIds: unknown }) =>
            coerceStringArray(r.sourceIds),
          ),
        ),
      ];
      const sourceEntities = new Map<string, string[]>();
      if (allSourceIds.length > 0) {
        const [factRows, expRows, obsRows] = await Promise.all([
          this.db
            .select({ id: worldFacts.id, entities: worldFacts.entities })
            .from(worldFacts)
            .where(inArray(worldFacts.id, allSourceIds)),
          this.db
            .select({ id: experiences.id, entities: experiences.entities })
            .from(experiences)
            .where(inArray(experiences.id, allSourceIds)),
          this.db
            .select({ id: observations.id, entities: observations.entities })
            .from(observations)
            .where(inArray(observations.id, allSourceIds)),
        ]);
        for (const row of [...factRows, ...expRows, ...obsRows]) {
          sourceEntities.set(row.id, coerceStringArray(row.entities));
        }
      }

      const now: Date = new Date();
      const updates: { id: string; entities: string[] }[] = [];
      for (const row of rows) {
        const bankEntityRows = entityRowsByBank.get(row.bankId) ?? [];
        const candidates: string[] = [
          ...new Set(
            coerceStringArray(row.sourceIds).flatMap(
              (sourceId: string) => sourceEntities.get(sourceId) ?? [],
            ),
          ),
        ];
        const effectiveCandidates: string[] =
          candidates.length > 0
            ? candidates
            : bankEntityRows.map((e: { name: string }) => e.name);
        const matched: string[] = filterEntitiesInText(
          row.statement,
          effectiveCandidates,
          bankEntityRows,
        );
        updates.push({ id: row.id, entities: matched });
        if (matched.length > 0) tagged += 1;
      }

      await this.db.transaction(async (tx) => {
        for (const update of updates) {
          await tx
            .update(observations)
            .set({
              ...(update.entities.length > 0
                ? { entities: update.entities }
                : {}),
              entitiesBackfilledAt: now,
              updatedAt: now,
            })
            .where(eq(observations.id, update.id));
        }
      });
      scanned += rows.length;
    }

    const [remainingRow] = await this.db
      .select({ count: count() })
      .from(observations)
      .where(isNull(observations.entitiesBackfilledAt));
    return {
      scanned,
      tagged,
      noMatch: scanned - tagged,
      backfilled: scanned,
      remaining: remainingRow?.count ?? 0,
    };
  }

  /**
   * 存量重打标：按文本子串命中收窄 world_facts/experiences 的 entities，
   * 只删不加；命中与否均写哨兵，重跑只补未扫行。
   */
  private async retagFactEntities(
    batchSize: number,
    table: 'world_facts' | 'experiences',
  ): Promise<EntitiesBackfillResult> {
    const target = table === 'world_facts' ? worldFacts : experiences;
    const contentCol =
      table === 'world_facts' ? worldFacts.content : experiences.content;
    const sentinelCol =
      table === 'world_facts'
        ? worldFacts.entitiesBackfilledAt
        : experiences.entitiesBackfilledAt;
    let scanned: number = 0;
    let tagged: number = 0;
    const entityRowsByBank = new Map<
      string,
      { name: string; aliases: unknown }[]
    >();
    const skillNameByFactId = new Map<string, string>();
    const maxRows = entityBackfillMaxRows();
    for (;;) {
      if (scanned >= maxRows) break;
      const rows = await this.db
        .select({
          id: target.id,
          bankId: target.bankId,
          content: contentCol,
          entities: target.entities,
        })
        .from(target)
        .where(isNull(sentinelCol))
        .orderBy(asc(target.id))
        .limit(Math.min(batchSize, maxRows - scanned));
      if (rows.length === 0) break;

      const bankIds: string[] = [
        ...new Set(rows.map((r: { bankId: string }) => r.bankId)),
      ];
      for (const bankId of bankIds) {
        if (entityRowsByBank.has(bankId)) continue;
        const entityRows = await this.db
          .select({ name: entities.name, aliases: entities.aliases })
          .from(entities)
          .where(eq(entities.bankId, bankId));
        entityRowsByBank.set(bankId, entityRows);
        if (table === 'world_facts') {
          const cardRows = await this.db
            .select({
              name: skillCards.name,
              sourceMemoryIds: skillCards.sourceMemoryIds,
            })
            .from(skillCards)
            .where(eq(skillCards.bankId, bankId));
          for (const card of cardRows) {
            for (const factId of coerceStringArray(card.sourceMemoryIds)) {
              skillNameByFactId.set(factId, card.name);
            }
          }
        }
      }

      const now: Date = new Date();
      const updates: { id: string; entities: string[] | null }[] = [];
      for (const row of rows) {
        const bankEntityRows = entityRowsByBank.get(row.bankId) ?? [];
        const current: string[] = coerceStringArray(row.entities);
        const matched: string[] = filterEntitiesInText(
          row.content,
          current,
          bankEntityRows,
        );
        const cardName = skillNameByFactId.get(row.id);
        if (cardName !== undefined && !matched.includes(cardName)) {
          matched.push(cardName);
        }
        if (matched.length > 0) tagged += 1;
        updates.push({
          id: row.id,
          entities:
            matched.length === current.length ? null : matched,
        });
      }

      await this.db.transaction(async (tx) => {
        for (const update of updates) {
          await tx
            .update(target)
            .set({
              ...(update.entities !== null
                ? { entities: update.entities }
                : {}),
              entitiesBackfilledAt: now,
              updatedAt: now,
            })
            .where(eq(target.id, update.id));
        }
      });
      scanned += rows.length;
    }

    const [remainingRow] = await this.db
      .select({ count: count() })
      .from(target)
      .where(isNull(sentinelCol));
    return {
      scanned,
      tagged,
      noMatch: scanned - tagged,
      backfilled: scanned,
      remaining: remainingRow?.count ?? 0,
    };
  }

  /**
   * 技能卡关系网存量修复：注册卡名实体、来源记忆补卡名标与正文命中标、
   * 查重补关系边；幂等可重跑。
   */
  async backfillSkillNetwork(): Promise<SkillNetworkBackfillResult> {
    const cards = await this.db
      .select({
        id: skillCards.id,
        bankId: skillCards.bankId,
        name: skillCards.name,
        sourceMemoryIds: skillCards.sourceMemoryIds,
      })
      .from(skillCards)
      .orderBy(asc(skillCards.id))
      .limit(1000);
    let entitiesRegistered = 0;
    let factsTagged = 0;
    let relationsInserted = 0;
    for (const card of cards) {
      const factIds: string[] = coerceStringArray(card.sourceMemoryIds);
      if (factIds.length === 0) continue;
      const facts = await this.db
        .select({
          id: worldFacts.id,
          content: worldFacts.content,
          entities: worldFacts.entities,
          occurredAt: worldFacts.occurredAt,
        })
        .from(worldFacts)
        .where(
          and(
            eq(worldFacts.bankId, card.bankId),
            inArray(worldFacts.id, factIds),
          ),
        );
      for (const fact of facts) {
        await this.db.transaction(async (tx) => {
          const network = await tagSkillCardNetwork(
            tx,
            card.bankId,
            card.name,
            fact.content,
            fact.occurredAt,
          );
          if (network.entityRegistered) entitiesRegistered += 1;
          relationsInserted += network.relationsInserted;
          const current: string[] = coerceStringArray(fact.entities);
          const merged: string[] = [
            ...new Set([...current, ...network.entities]),
          ];
          if (merged.length !== current.length) {
            await tx
              .update(worldFacts)
              .set({ entities: merged, updatedAt: new Date() })
              .where(eq(worldFacts.id, fact.id));
            factsTagged += 1;
          }
        });
      }
    }
    return {
      cards: cards.length,
      entitiesRegistered,
      factsTagged,
      relationsInserted,
    };
  }

  private async backfillBm25Rows(
    table: typeof worldFacts | typeof experiences | typeof observations,
    contentColumn: AnyPgColumn,
    batchSize: number,
  ): Promise<void> {
    const maxRows = 5000;
    let processed = 0;
    for (;;) {
      const rows = await this.db
        .select({ id: table.id, content: contentColumn })
        .from(table)
        .where(sql`bm25_terms IS NULL AND nullif(trim(${contentColumn}), '') IS NOT NULL`)
        .orderBy(asc(table.id))
        .limit(batchSize);
      if (rows.length === 0 || processed >= maxRows) return;
      await this.db.transaction(async (tx) => {
        for (const row of rows) {
          await tx
            .update(table)
            .set({ bm25Terms: bm25TermsOf(row.content) })
            .where(eq(table.id, row.id));
        }
      });
      processed += rows.length;
    }
  }

  /** M4 计量概览：聚合窗口内 usage_metrics，按 METRIC_PHASES 顺序出 phase 行与合计 */
  async getMetricsOverview(days: number): Promise<MetricsOverview> {
    const windowStart = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const rows = await this.db
      .select({
        phase: usageMetrics.phase,
        rowCount: sql<number>`cast(count(*) as int)`,
        calls: sql<number>`cast(coalesce(sum(${usageMetrics.callCount}), 0) as int)`,
        promptTokens: sql<number>`cast(coalesce(sum(${usageMetrics.promptTokens}), 0) as int)`,
        completionTokens: sql<number>`cast(coalesce(sum(${usageMetrics.completionTokens}), 0) as int)`,
        avgDurationMs: sql<number>`cast(coalesce(avg(${usageMetrics.durationMs}), 0) as double precision)`,
        p50DurationMs: sql<number>`cast(coalesce(percentile_cont(0.5) within group (order by ${usageMetrics.durationMs}), 0) as double precision)`,
        p95DurationMs: sql<number>`cast(coalesce(percentile_cont(0.95) within group (order by ${usageMetrics.durationMs}), 0) as double precision)`,
        failures: sql<number>`cast(count(*) filter (where ${usageMetrics.success} = false) as int)`,
        rateLimited: sql<number>`cast(count(*) filter (where ${usageMetrics.detail} like '[RATE_LIMITED]%') as int)`,
      })
      .from(usageMetrics)
      .where(gte(usageMetrics.createdAt, windowStart))
      .groupBy(usageMetrics.phase);

    const byPhase = new Map(rows.map((row) => [row.phase, row]));
    const observePhases: MetricPhase[] = ['recall_observe', 'retain_observe'];
    const phaseRows: MetricsPhaseRow[] = [];
    const totals = {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      thresholdSkipped: 0,
    };
    let recalls = 0;
    let avgRecallMs = 0;
    let p50RecallMs = 0;
    let p95RecallMs = 0;

    for (const phase of METRIC_PHASES) {
      if (phase === 'threshold_skipped') {
        // 门槛跳过行不计入 LLM phase 行，只进 totals.thresholdSkipped
        totals.thresholdSkipped = byPhase.get(phase)?.rowCount ?? 0;
        continue;
      }
      const row = byPhase.get(phase);
      if (!row) continue;
      phaseRows.push({
        phase,
        calls: row.calls,
        promptTokens: row.promptTokens,
        completionTokens: row.completionTokens,
        avgDurationMs: row.avgDurationMs,
        p50DurationMs: row.p50DurationMs,
        p95DurationMs: row.p95DurationMs,
        failures: row.failures,
        rateLimited: row.rateLimited,
      });
      // totals 只合计 LLM phase（排除观测行）
      if (!observePhases.includes(phase)) {
        totals.calls += row.calls;
        totals.promptTokens += row.promptTokens;
        totals.completionTokens += row.completionTokens;
      }
      if (phase === 'recall_observe') {
        recalls = row.rowCount;
        avgRecallMs = row.avgDurationMs;
        p50RecallMs = row.p50DurationMs;
        p95RecallMs = row.p95DurationMs;
      }
    }

    const [skillTrials, contradiction, retainQueue] = await Promise.all([
      this.getSkillTrialStats(),
      this.contradictionService.getStats(),
      this.getRetainQueueHealth(),
    ]);

    return {
      days,
      phases: phaseRows,
      totals,
      recalls,
      avgRecallMs,
      p50RecallMs,
      p95RecallMs,
      retainQueue,
      skillTrials,
      contradiction,
    };
  }

  /**
   * 异步写入队列健康度：在途行无健康度指标时，积压只能人工翻审计页。
   * 判龄列用 _updated_at（与 reclaimStaleExtracting 同源，勿改 createdAt）。
   * 全局口径：usage_metrics.bank_id 恒空，本段不按库拆分。
   */
  private async getRetainQueueHealth(): Promise<RetainQueueHealth> {
    const rows = await this.db
      .select({
        status: retainAudit.status,
        rowCount: sql<number>`cast(count(*) as int)`,
        oldestAgeMs: sql<number>`cast(coalesce(max(extract(epoch from (now() - ${retainAudit.updatedAt})) * 1000), 0) as double precision)`,
        stale: sql<number>`cast(count(*) filter (where ${retainAudit.updatedAt} < now() - interval '10 minutes') as int)`,
      })
      .from(retainAudit)
      .where(inArray(retainAudit.status, ['processing', 'extracting']))
      .groupBy(retainAudit.status);

    let processing = 0;
    let extracting = 0;
    let oldestAgeMs = 0;
    let stale = 0;
    for (const row of rows) {
      if (row.status === 'processing') processing = row.rowCount;
      if (row.status === 'extracting') extracting = row.rowCount;
      oldestAgeMs = Math.max(oldestAgeMs, row.oldestAgeMs);
      stale += row.stale;
    }
    return {
      inflight: processing + extracting,
      processing,
      extracting,
      oldestAgeMs: Math.round(oldestAgeMs),
      stale,
    };
  }

  /** v1.49.0 技能卡自动生成统计（全局口径，与概览其它段一致） */
  private async getSkillAutogenStats(): Promise<SkillAutogenStats> {
    const [candidateRows, episodeRows, pendingRows] = await Promise.all([
      this.db
        .select({
          status: skillCandidates.status,
          rowCount: sql<number>`cast(count(*) as int)`,
        })
        .from(skillCandidates)
        .groupBy(skillCandidates.status),
      this.db
        .select({ total: sql<number>`cast(count(*) as int)` })
        .from(taskEpisodes),
      this.db
        .select({ total: sql<number>`cast(count(*) as int)` })
        .from(taskEpisodes)
        .where(isNull(taskEpisodes.processedAt)),
    ]);
    const stats: SkillAutogenStats = {
      candidatesPending: 0,
      candidatesTotal: 0,
      acceptedTotal: 0,
      rejectedTotal: 0,
      verifyFailedTotal: 0,
      episodesUnprocessed: Number(pendingRows[0]?.total ?? 0),
      episodesTotal: Number(episodeRows[0]?.total ?? 0),
    };
    for (const row of candidateRows) {
      const total = Number(row.rowCount ?? 0);
      stats.candidatesTotal += total;
      if (row.status === 'pending') stats.candidatesPending += total;
      else if (row.status === 'accepted') stats.acceptedTotal += total;
      else if (row.status === 'rejected') stats.rejectedTotal += total;
      else if (row.status === 'verify_failed') stats.verifyFailedTotal += total;
    }
    return stats;
  }

  /** L1 技能试验统计（阶段 2）：本自然周上报量 + 累计试验 + 状态分布（全库） */
  private async getSkillTrialStats(): Promise<SkillTrialStats> {
    // 本自然周（周一 00:00，业务时区 Asia/Shanghai）起的 trial 上报条数
    const weekStart: Date = shanghaiWeekStart();

    const [weekRow, cardRows, statusRows] = await Promise.all([
      this.db
        .select({ weekTrials: sql<number>`cast(count(*) as int)` })
        .from(skillEvents)
        .where(
          and(
            eq(skillEvents.eventType, 'trial'),
            gte(skillEvents.createdAt, weekStart),
          ),
        ),
      this.db
        .select({
          attempts: sql<number>`cast(coalesce(sum(${skillCards.trialsAttempted}), 0) as int)`,
          passes: sql<number>`cast(coalesce(sum(${skillCards.trialsPassed}), 0) as int)`,
        })
        .from(skillCards),
      this.db
        .select({
          status: skillCards.status,
          rowCount: sql<number>`cast(count(*) as int)`,
        })
        .from(skillCards)
        .groupBy(skillCards.status),
    ]);

    const statusCounts: Record<SkillCardStatus, number> = {
      candidate: 0,
      active: 0,
      archived: 0,
    };
    for (const row of statusRows) {
      if (row.status === 'active' || row.status === 'archived') {
        statusCounts[row.status] = Number(row.rowCount ?? 0);
      } else {
        statusCounts.candidate += Number(row.rowCount ?? 0);
      }
    }

    return {
      weekTrials: Number(weekRow[0]?.weekTrials ?? 0),
      totalAttempts: Number(cardRows[0]?.attempts ?? 0),
      totalPasses: Number(cardRows[0]?.passes ?? 0),
      statusCounts,
    };
  }

  async getOverview(): Promise<OpsOverview> {
    const bankRows = await this.db
      .select({ id: banks.id, name: banks.name })
      .from(banks)
      .orderBy(asc(banks.createdAt));
    const factRows = await this.db
      .select({ bankId: worldFacts.bankId, cnt: count() })
      .from(worldFacts)
      .groupBy(worldFacts.bankId);
    const expRows = await this.db
      .select({ bankId: experiences.bankId, cnt: count() })
      .from(experiences)
      .groupBy(experiences.bankId);
    const obsRows = await this.db
      .select({ bankId: observations.bankId, cnt: count() })
      .from(observations)
      .groupBy(observations.bankId);
    const mmRows = await this.db
      .select({ bankId: mentalModels.bankId, cnt: count() })
      .from(mentalModels)
      .groupBy(mentalModels.bankId);
    const entRows = await this.db
      .select({ bankId: entities.bankId, cnt: count() })
      .from(entities)
      .groupBy(entities.bankId);
    const auditRows = await this.db
      .select({ bankId: retainAudit.bankId, cnt: count() })
      .from(retainAudit)
      .groupBy(retainAudit.bankId);
    const lastRows = await this.db
      .select({ bankId: retainAudit.bankId, lastWriteAt: max(retainAudit.createdAt) })
      .from(retainAudit)
      .groupBy(retainAudit.bankId);
    const agentRows = await this.db
      .select({ bankId: agents.bankId, agentName: agents.agentName })
      .from(agents)
      .orderBy(asc(agents.onboardedAt));

    const toMap = (rows: { bankId: string; cnt: number }[]) => {
      const map = new Map<string, number>();
      for (const row of rows) map.set(row.bankId, row.cnt);
      return map;
    };
    const factMap = toMap(factRows);
    const expMap = toMap(expRows);
    const obsMap = toMap(obsRows);
    const mmMap = toMap(mmRows);
    const entMap = toMap(entRows);
    const auditMap = toMap(auditRows);

    const lastMap = new Map<string, unknown>();
    for (const row of lastRows) lastMap.set(row.bankId, row.lastWriteAt);

    const firstAgentMap = new Map<string, string>();
    for (const row of agentRows) {
      if (!firstAgentMap.has(row.bankId)) {
        firstAgentMap.set(row.bankId, row.agentName);
      }
    }

    const sum = (map: Map<string, number>): number => {
      let total = 0;
      for (const value of map.values()) total += value;
      return total;
    };

    const bankUsages: BankUsage[] = bankRows.map((bank) => ({
      bankId: bank.id,
      bankName: bank.name,
      agentName: firstAgentMap.get(bank.id) ?? null,
      facts: factMap.get(bank.id) ?? 0,
      experiences: expMap.get(bank.id) ?? 0,
      observations: obsMap.get(bank.id) ?? 0,
      mentalModels: mmMap.get(bank.id) ?? 0,
      entities: entMap.get(bank.id) ?? 0,
      auditCount: auditMap.get(bank.id) ?? 0,
      lastWriteAt: toIsoOrNull(lastMap.get(bank.id)),
    }));

    const skillAutogen = await this.getSkillAutogenStats();

    return {
      banks: bankUsages,
      totals: {
        banks: bankRows.length,
        facts: sum(factMap),
        experiences: sum(expMap),
        observations: sum(obsMap),
        entities: sum(entMap),
        audits: sum(auditMap),
      },
      skillAutogen,
    };
  }
}

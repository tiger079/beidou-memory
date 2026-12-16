import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, asc, desc, eq, gt, like, sql } from 'drizzle-orm';
import {
  banks,
  beliefEvents,
  consolidationRuns,
  invalidatedMemoryUnits,
  observations,
  worldFacts,
} from '@server/database/schema';
import type { ConsolidationRunResult } from '@shared/api.interface';
import { AiService, coerceStringArray, type TriageDecision } from './ai.service';
import { formatMemoryDateLabel, sha256Hex } from './memory-primitives';
import { bm25TermsOf } from './bm25-tokenize';
import {
  captureAndDeleteLinks,
  capturePreimage,
} from './memory-archive.shared';
import { mergedEntities } from './entity-retag.shared';
import { skillSourceExclusionSql } from './skill-source.shared';

/** 候选 content 送入 LLM 前的截断长度 */
const ENTRY_CONTENT_MAX = 200;
/** 存档 detail 截断长度 */
const ARCHIVE_DETAIL_MAX = 500;
/** 运行记录 detail 截断长度 */
const RUN_DETAIL_MAX = 2000;
const DEFAULT_LIMIT = 40;
const MIN_LIMIT = 1;
const MAX_LIMIT = 100;
/** 预筛：归一化后长度低于此值的条目视为 chatter，不进 LLM */
const CHATTER_MIN_LENGTH = 8;
/** 交叉验证：drop/keep 内容至少共有的显著词元数 */
const OVERLAP_MIN_TOKENS = 2;
/** 增量运行标记：写在运行记录 detail 首部（携带候选读取开始时刻 ISO），
 * 水位只认带此标记的运行，且取标记内时刻而非运行落库时刻 */
const INCREMENTAL_RUN_MARK = '[incremental] ';

/** 候选条目（跨 world_facts / observations） */
interface ConsolidationCandidate {
  id: string;
  content: string;
  network: 'world_facts' | 'observations';
  occurredAt: string | null;
  createdAt: string;
}

export interface ConsolidateOptions {
  /** true：仅分诊上次运行后新增的记忆（周任务增量模式）；默认全量取最早一批 */
  incremental?: boolean;
}

/** 事务内收集、事务提交后落盘的信念事件（append-only） */
type PendingBeliefEvent = typeof beliefEvents.$inferInsert;

@Injectable()
export class ConsolidationService {
  private readonly logger = new Logger(ConsolidationService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
  ) {}

  async consolidate(
    bankId: string,
    limit?: number,
    options?: ConsolidateOptions,
  ): Promise<ConsolidationRunResult> {
    const effectiveLimit: number = Math.min(
      MAX_LIMIT,
      Math.max(MIN_LIMIT, limit ?? DEFAULT_LIMIT),
    );

    const bankRows = await this.db
      .select({ id: banks.id })
      .from(banks)
      .where(eq(banks.id, bankId));
    if (bankRows.length === 0) {
      throw new BadRequestException(`记忆库不存在: ${bankId}`);
    }

    const factBudget: number = Math.ceil(effectiveLimit / 2);
    const obsBudget: number = effectiveLimit - factBudget;
    const watermark: Date | null =
      options?.incremental === true ? await this.lastRunAt(bankId) : null;
    // 水位基准取候选读取开始时刻：分诊 LLM 耗时窗口内新写入的记忆
    // createdAt 晚于此时刻，下轮增量仍能命中；若取运行落库时刻会被永久跳过
    const scanStartedAt: Date = new Date();

    const factCandidates = await this.loadFactCandidates(
      bankId,
      factBudget,
      watermark,
    );
    const obsCandidates = await this.loadObservationCandidates(
      bankId,
      obsBudget,
      watermark,
    );
    let candidates: ConsolidationCandidate[] = [
      ...factCandidates,
      ...obsCandidates,
    ];

    // 本地预筛（对齐官方 triage 的 cheap decision-model 预筛）：
    // chatter 过短条目直接剔除；归一化文本完全相同的同批条目本地合并（保留最早）
    const preScreen = await this.preScreen(bankId, candidates);
    candidates = preScreen.kept;

    const candidateIds: Set<string> = new Set(
      candidates.map((row: ConsolidationCandidate) => row.id),
    );
    const networkById = new Map<string, 'world_facts' | 'observations'>(
      candidates.map(
        (row: ConsolidationCandidate) => [row.id, row.network] as const,
      ),
    );
    const snapshotById = new Map<string, string>(
      candidates.map((row: ConsolidationCandidate) => [row.id, row.content]),
    );

    if (candidates.length === 0) {
      const emptyDetail: string | null =
        preScreen.chatter + preScreen.restates > 0
          ? `预筛: chatter=${preScreen.chatter} restates=${preScreen.restates}，无可分诊候选`
          : null;
      const emptyRun = await this.db
        .insert(consolidationRuns)
        .values({
          bankId,
          candidates: preScreen.chatter + preScreen.restates,
          merged: preScreen.restates,
          invalidated: 0,
          detail: this.markRunDetail(emptyDetail, options, scanStartedAt),
        })
        .returning({ id: consolidationRuns.id });
      return {
        runId: emptyRun[0].id,
        candidates: preScreen.chatter + preScreen.restates,
        merged: preScreen.restates,
        invalidated: 0,
      };
    }

    const memoryEntries: string = candidates
      .map((row: ConsolidationCandidate) => {
        const occurred = row.occurredAt
          ? row.occurredAt.slice(0, 10)
          : null;
        const stated = row.createdAt ? row.createdAt.slice(0, 10) : null;
        const datePart: string = formatMemoryDateLabel(occurred, stated);
        return `[${row.id}] (${row.network === 'world_facts' ? 'world_fact' : 'observation'}) ${datePart}${row.content.slice(0, ENTRY_CONTENT_MAX)}`;
      })
      .join('\n');

    const decisions: TriageDecision[] = await this.aiService.triage(
      memoryEntries,
    );

    // 防幻觉校验：dropId 必须在候选集合内；同一 dropId 只应用一次；
    // merge 额外要求 keepId 在候选集内且不等于 dropId。
    // 交叉验证（对齐官方 cross-check）：duplicate/merge 要求 drop 与 keep
    // 内容存在足够共同显著词元，否则视为不可信跳过
    const seenDropIds: Set<string> = new Set();
    const applicable: TriageDecision[] = [];
    let skipped: number = 0;
    let crossCheckFailed: number = 0;
    for (const decision of decisions) {
      if (decision.verdict === 'keep') continue;
      if (!decision.dropId || !candidateIds.has(decision.dropId)) {
        skipped += 1;
        continue;
      }
      if (decision.verdict === 'merge') {
        if (!decision.keepId || !candidateIds.has(decision.keepId) || decision.keepId === decision.dropId) {
          skipped += 1;
          continue;
        }
      }
      if (
        (decision.verdict === 'duplicate' || decision.verdict === 'merge') &&
        decision.keepId &&
        candidateIds.has(decision.keepId)
      ) {
        const overlap = this.sharedSignificantTokens(
          snapshotById.get(decision.dropId) ?? '',
          snapshotById.get(decision.keepId) ?? '',
        );
        if (overlap < OVERLAP_MIN_TOKENS) {
          crossCheckFailed += 1;
          continue;
        }
      }
      if (seenDropIds.has(decision.dropId)) continue;
      seenDropIds.add(decision.dropId);
      applicable.push(decision);
    }
    if (skipped > 0) {
      this.logger.warn(
        `分诊返回 ${skipped} 条 dropId 不在候选集合内，已跳过（防幻觉）`,
      );
    }
    if (crossCheckFailed > 0) {
      this.logger.warn(
        `${crossCheckFailed} 条分诊决策未通过内容重叠交叉验证，已跳过`,
      );
    }

    const applied = await this.db.transaction(async (tx) => {
      let merged: number = 0;
      let invalidated: number = 0;
      let sourcesChanged: number = 0;
      const summaries: string[] = [];
      const pendingEvents: PendingBeliefEvent[] = [];
      for (const decision of applicable) {
        const network = networkById.get(decision.dropId) ?? 'world_facts';

        // 写回前重查源记忆（对齐官方 _sources_changed_since_read）：
        // 分诊后若内容已被并发修改，放弃该决策避免误删/误合
        let keepContentVerified: string | null = null;
        if (decision.verdict === 'merge') {
          const keepNetwork = networkById.get(decision.keepId);
          const keepContent =
            keepNetwork === undefined
              ? null
              : await this.readContent(tx, keepNetwork, decision.keepId);
          keepContentVerified = keepContent;
          if (keepContent !== snapshotById.get(decision.keepId)) {
            sourcesChanged += 1;
            continue;
          }
        }
        const dropContent = await this.readContent(tx, network, decision.dropId);
        if (dropContent === null) continue;
        if (dropContent !== snapshotById.get(decision.dropId)) {
          sourcesChanged += 1;
          continue;
        }

        const dropLinks = await captureAndDeleteLinks(tx, bankId, decision.dropId);
        const dropPreimage = await capturePreimage(tx, network, decision.dropId);
        const deleted =
          network === 'world_facts'
            ? await tx
                .delete(worldFacts)
                .where(eq(worldFacts.id, decision.dropId))
                .returning({
                  id: worldFacts.id,
                  content: worldFacts.content,
                  entities: worldFacts.entities,
                })
            : await tx
                .delete(observations)
                .where(eq(observations.id, decision.dropId))
                .returning({
                  id: observations.id,
                  content: observations.statement,
                  entities: observations.entities,
                });
        if (deleted.length === 0) continue;
        const original = deleted[0];

        if (decision.verdict === 'merge' && decision.mergedContent.trim().length > 0) {
          const networkOfKeep = networkById.get(decision.keepId);
          if (networkOfKeep === 'world_facts') {
            const mergedFactEntities: string[] = await mergedEntities(
              tx,
              bankId,
              'world_facts',
              decision.keepId,
              decision.mergedContent,
              coerceStringArray(original.entities),
            );
            await tx
              .update(worldFacts)
              .set({
                content: decision.mergedContent,
                bm25Terms: bm25TermsOf(decision.mergedContent),
                entities: mergedFactEntities,
                entitiesBackfilledAt: new Date(),
              })
              .where(eq(worldFacts.id, decision.keepId));
          } else if (networkOfKeep === 'observations') {
            const mergedObservationEntities: string[] = await mergedEntities(
              tx,
              bankId,
              'observations',
              decision.keepId,
              decision.mergedContent,
              coerceStringArray(original.entities),
            );
            await tx
              .update(observations)
              .set({
                statement: decision.mergedContent,
                bm25Terms: bm25TermsOf(decision.mergedContent),
                entities: mergedObservationEntities,
                entitiesBackfilledAt: new Date(),
                sourceIds: await this.mergedSourceIds(tx, decision.keepId, [
                  decision.dropId,
                ]),
              })
              .where(eq(observations.id, decision.keepId));
          }
        } else if (
          (decision.verdict === 'duplicate' ||
            decision.verdict === 'merge') &&
          networkById.get(decision.keepId) === 'observations'
        ) {
          // 观察吸收被合并/去重的源记忆 id，供 prefer_observations 召回过滤
          await tx
            .update(observations)
            .set({
              sourceIds: await this.mergedSourceIds(tx, decision.keepId, [
                decision.dropId,
              ]),
            })
            .where(eq(observations.id, decision.keepId));
        }

        await tx.insert(invalidatedMemoryUnits).values({
          bankId,
          sourceTable: network,
          sourceId: decision.dropId,
          content: original.content,
          reason: decision.verdict,
          detail: `${decision.verdict}${decision.keepId ? ` → ${decision.keepId}` : ''}: ${decision.reason}`.slice(
            0,
            ARCHIVE_DETAIL_MAX,
          ),
          causalLinks: dropLinks,
          preimage: dropPreimage,
        });
        if (decision.verdict === 'duplicate' || decision.verdict === 'merge') {
          merged += 1;
        } else {
          invalidated += 1;
        }
        summaries.push(
          `${decision.dropId} ${decision.verdict}: ${decision.reason}`,
        );

        // M2 信念账本：merge 写 supersede（带前像），duplicate/stale 写 invalidate；
        // 事务内只收集，提交后统一落盘，写入失败不阻断主流程
        if (decision.verdict === 'merge') {
          const mergedStatement =
            decision.mergedContent.trim().length > 0
              ? decision.mergedContent
              : (keepContentVerified ?? '');
          pendingEvents.push({
            bankId,
            subject: original.content.slice(0, 50),
            eventType: 'supersede',
            oldId: decision.dropId,
            oldHash: sha256Hex(original.content),
            newId: decision.keepId ?? null,
            newHash:
              mergedStatement.length > 0 ? sha256Hex(mergedStatement) : null,
            preimage: original.content,
            detail: decision.reason,
          });
        } else {
          pendingEvents.push({
            bankId,
            subject: original.content.slice(0, 50),
            eventType: 'invalidate',
            oldId: decision.dropId,
            oldHash: sha256Hex(original.content),
            newId: null,
            newHash: null,
            preimage: null,
            detail: decision.reason,
          });
        }
      }
      return {
        merged,
        invalidated,
        summaries,
        sourcesChanged,
        pendingEvents,
      };
    });

    // M2：账本在事务提交后落盘（append-only，单条失败仅告警不阻断）
    for (const event of applied.pendingEvents) {
      try {
        await this.db.insert(beliefEvents).values(event);
      } catch (error) {
        this.logger.warn(
          `信念事件写入失败（不阻断巩固）oldId=${String(event.oldId)}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    const statsPrefix =
      `预筛: chatter=${preScreen.chatter} restates=${preScreen.restates} ` +
      `交叉验证跳过=${crossCheckFailed} 并发变更跳过=${applied.sourcesChanged}`;
    const detail: string | null =
      applied.summaries.length > 0
        ? `${statsPrefix} | ${applied.summaries.join(' | ')}`.slice(0, RUN_DETAIL_MAX)
        : statsPrefix.slice(0, RUN_DETAIL_MAX);

    const runRows = await this.db
      .insert(consolidationRuns)
      .values({
        bankId,
        candidates: candidates.length + preScreen.chatter + preScreen.restates,
        merged: applied.merged + preScreen.restates,
        invalidated: applied.invalidated + preScreen.chatter,
        detail: this.markRunDetail(detail, options, scanStartedAt),
      })
      .returning({ id: consolidationRuns.id });

    this.logger.log(
      `巩固运行完成: bankId=${bankId} candidates=${candidates.length} ` +
        `merged=${applied.merged}+${preScreen.restates}(预筛) ` +
        `invalidated=${applied.invalidated} chatter=${preScreen.chatter} ` +
        `crossCheckFailed=${crossCheckFailed} sourcesChanged=${applied.sourcesChanged}`,
    );

    return {
      runId: runRows[0].id,
      candidates: candidates.length + preScreen.chatter + preScreen.restates,
      merged: applied.merged + preScreen.restates,
      invalidated: applied.invalidated + preScreen.chatter,
    };
  }

  /** 预筛：chatter 存档并删除，归一化完全相同的同批条目本地合并（保留最早，其余直接存档） */
  private async preScreen(
    bankId: string,
    candidates: ConsolidationCandidate[],
  ): Promise<{
    kept: ConsolidationCandidate[];
    chatter: number;
    restates: number;
  }> {
    const kept: ConsolidationCandidate[] = [];
    let chatter = 0;
    let restates = 0;
    const seenNormalized = new Map<string, ConsolidationCandidate>();
    for (const row of candidates) {
      const normalized = row.content.toLowerCase().replace(/\s+/gu, '');
      if (normalized.length < CHATTER_MIN_LENGTH) {
        chatter += 1;
        await this.db.transaction(async (tx): Promise<void> => {
          const chatterLinks = await captureAndDeleteLinks(tx, bankId, row.id);
          const chatterPreimage = await capturePreimage(tx, row.network, row.id);
          await tx.insert(invalidatedMemoryUnits).values({
            bankId,
            sourceTable: row.network,
            sourceId: row.id,
            content: row.content,
            reason: 'chatter',
            detail: '预筛: 归一化长度低于阈值，作为噪声存档',
            causalLinks: chatterLinks,
            preimage: chatterPreimage,
          });
          await (
            row.network === 'world_facts'
              ? tx.delete(worldFacts).where(eq(worldFacts.id, row.id))
              : tx.delete(observations).where(eq(observations.id, row.id))
          );
        });
        continue;
      }
      const first = seenNormalized.get(normalized);
      if (first) {
        restates += 1;
        await this.db.transaction(async (tx): Promise<void> => {
          const restateLinks = await captureAndDeleteLinks(tx, bankId, row.id);
          const restatePreimage = await capturePreimage(tx, row.network, row.id);
          await tx.insert(invalidatedMemoryUnits).values({
            bankId,
            sourceTable: row.network,
            sourceId: row.id,
            content: row.content,
            reason: 'duplicate',
            detail: `预筛: 归一化文本与 ${first.id} 完全相同，本地合并`,
            causalLinks: restateLinks,
            preimage: restatePreimage,
          });
          await (
            row.network === 'world_facts'
              ? tx.delete(worldFacts).where(eq(worldFacts.id, row.id))
              : tx.delete(observations).where(eq(observations.id, row.id))
          );
        });
        try {
          await this.db.insert(beliefEvents).values({
            bankId,
            subject: row.content.slice(0, 50),
            eventType: 'invalidate',
            oldId: row.id,
            oldHash: sha256Hex(row.content),
            newId: null,
            newHash: null,
            preimage: null,
            detail: `预筛: 归一化文本与 ${first.id} 完全相同，本地合并`,
          });
        } catch (error) {
          this.logger.warn(
            `预筛信念事件写入失败（不阻断巩固）oldId=${row.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
        continue;
      }
      seenNormalized.set(normalized, row);
      kept.push(row);
    }
    return { kept, chatter, restates };
  }

  /** 共同显著词元数：英文/数字词（长度≥2）+ 中文二元组 */
  private sharedSignificantTokens(a: string, b: string): number {
    const tokenize = (text: string): Set<string> => {
      const tokens = new Set<string>();
      for (const m of text.toLowerCase().matchAll(/[a-z0-9_]{2,}/gu)) {
        tokens.add(m[0]);
      }
      for (const m of text.matchAll(/[\u4e00-\u9fff]+/gu)) {
        const seg = m[0];
        for (let i = 0; i + 2 <= seg.length; i += 1) {
          tokens.add(seg.slice(i, i + 2));
        }
      }
      return tokens;
    };
    const tokensA = tokenize(a);
    let shared = 0;
    for (const token of tokenize(b)) {
      if (tokensA.has(token)) shared += 1;
    }
    return shared;
  }

  /** 观察吸收新源 id 后的合并 source_ids（去重） */
  private async mergedSourceIds(
    tx: PostgresJsDatabase,
    observationId: string,
    newIds: string[],
  ): Promise<string[]> {
    const rows = await tx
      .select({ sourceIds: observations.sourceIds })
      .from(observations)
      .where(eq(observations.id, observationId));
    const existing =
      rows.length > 0 ? coerceStringArray(rows[0].sourceIds) : [];
    return [...new Set([...existing, ...newIds])];
  }

  private async readContent(
    tx: PostgresJsDatabase,
    network: 'world_facts' | 'observations',
    id: string,
  ): Promise<string | null> {
    if (network === 'world_facts') {
      const rows = await tx
        .select({ content: worldFacts.content })
        .from(worldFacts)
        .where(eq(worldFacts.id, id));
      return rows.length > 0 ? rows[0].content : null;
    }
    const rows = await tx
      .select({ statement: observations.statement })
      .from(observations)
      .where(eq(observations.id, id));
    return rows.length > 0 ? rows[0].statement : null;
  }

  /**
   * 增量运行标记：detail 首部写 INCREMENTAL_RUN_MARK + 候选读取开始时刻 ISO。
   * 增量模式即使无统计也写标记，否则该次运行不推水位会重复分诊。
   */
  private markRunDetail(
    detail: string | null,
    options?: ConsolidateOptions,
    scanStartedAt?: Date,
  ): string | null {
    if (options?.incremental !== true) return detail;
    const mark: string = `${INCREMENTAL_RUN_MARK}${(scanStartedAt ?? new Date()).toISOString()} `;
    return `${mark}${detail ?? ''}`.slice(0, RUN_DETAIL_MAX);
  }

  /**
   * 增量水位：只认增量运行（detail 带 INCREMENTAL_RUN_MARK），取标记内的
   * 候选读取开始时刻；旧格式无时刻时回退运行 createdAt（兼容存量记录）。
   * 全量运行只处理最早一批，若也推进水位，更早的未处理存量会永久进不了增量窗口。
   */
  async lastRunAt(bankId: string): Promise<Date | null> {
    const rows = await this.db
      .select({
        createdAt: consolidationRuns.createdAt,
        detail: consolidationRuns.detail,
      })
      .from(consolidationRuns)
      .where(
        and(
          eq(consolidationRuns.bankId, bankId),
          like(consolidationRuns.detail, `${INCREMENTAL_RUN_MARK}%`),
        ),
      )
      .orderBy(desc(consolidationRuns.createdAt))
      .limit(1);
    if (rows.length === 0) return null;
    const detail: string = rows[0].detail ?? '';
    const isoMatch: RegExpMatchArray | null = detail
      .slice(INCREMENTAL_RUN_MARK.length)
      .match(/^\d{4}-\d{2}-\d{2}T\S+/u);
    if (isoMatch !== null) {
      const parsed = new Date(isoMatch[0]);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return rows[0].createdAt;
  }

  /** world_facts 候选：无水位取最早一批；有水位取水位后新增。
   * 技能来源豁免与空正文过滤在 LIMIT 前下推 SQL，避免保护行占满预算
   * 产生空候选后推水位致普通记忆永久漏扫 */
  private async loadFactCandidates(
    bankId: string,
    budget: number,
    watermark: Date | null,
  ): Promise<ConsolidationCandidate[]> {
    if (budget <= 0) return [];
    const baseConditions = [
      eq(worldFacts.bankId, bankId),
      sql`length(trim(${worldFacts.content})) > 0`,
      skillSourceExclusionSql(bankId),
    ];
    const rows =
      watermark === null
        ? await this.db
            .select({
              id: worldFacts.id,
              content: worldFacts.content,
              occurredAt: worldFacts.occurredAt,
              createdAt: worldFacts.createdAt,
            })
            .from(worldFacts)
            .where(and(...baseConditions))
            .orderBy(asc(worldFacts.createdAt))
            .limit(budget)
        : await this.db
            .select({
              id: worldFacts.id,
              content: worldFacts.content,
              occurredAt: worldFacts.occurredAt,
              createdAt: worldFacts.createdAt,
            })
            .from(worldFacts)
            .where(
              and(...baseConditions, gt(worldFacts.createdAt, watermark)),
            )
            .orderBy(asc(worldFacts.createdAt))
            .limit(budget);
    return rows.map(
        (
          r: {
            id: string;
            content: string;
            occurredAt: Date | null;
            createdAt: Date;
          },
        ): ConsolidationCandidate => ({
          id: r.id,
          content: r.content,
          network: 'world_facts',
          occurredAt: r.occurredAt ? r.occurredAt.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        }),
      );
  }

  /** observations 候选：与 world_facts 同一水位策略 */
  private async loadObservationCandidates(
    bankId: string,
    budget: number,
    watermark: Date | null,
  ): Promise<ConsolidationCandidate[]> {
    if (budget <= 0) return [];
    const baseConditions = [
      eq(observations.bankId, bankId),
      sql`length(trim(${observations.statement})) > 0`,
    ];
    const rows =
      watermark === null
        ? await this.db
            .select({
              id: observations.id,
              content: observations.statement,
              createdAt: observations.createdAt,
            })
            .from(observations)
            .where(and(...baseConditions))
            .orderBy(asc(observations.createdAt))
            .limit(budget)
        : await this.db
            .select({
              id: observations.id,
              content: observations.statement,
              createdAt: observations.createdAt,
            })
            .from(observations)
            .where(
              and(...baseConditions, gt(observations.createdAt, watermark)),
            )
            .orderBy(asc(observations.createdAt))
            .limit(budget);
    return rows.map(
      (
        r: { id: string; content: string; createdAt: Date },
      ): ConsolidationCandidate => ({
        id: r.id,
        content: r.content,
        network: 'observations',
        occurredAt: null,
        createdAt: r.createdAt.toISOString(),
      }),
    );
  }
}

import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import {
  beliefEvents,
  invalidatedMemoryUnits,
  worldFacts,
} from '@server/database/schema';
import { AiService, coerceStringArray } from './ai.service';
import { bm25TermsOf } from './bm25-tokenize';
import {
  captureAndDeleteLinks,
  capturePreimage,
} from './memory-archive.shared';
import { mergedEntities } from './entity-retag.shared';
import { formatMemoryDateLabel, sha256Hex } from './memory-primitives';
import { sanitizeUtf8 } from './text-sanitize';
import {
  loadSkillSourceIds,
  skillSourceExclusionSql,
} from './skill-source.shared';

/** 精确去重与 LLM 候选的时间窗口（天） */
const WINDOW_DAYS = 90;
/** 送 LLM 分诊的候选条数上限（近 90 天按创建时间倒序） */
const LLM_CANDIDATE_LIMIT = 60;
/** 候选不足此数直接跳过该 bank，省 LLM 调用 */
const MIN_LLM_CANDIDATES = 5;
/** 单 bank 单次最多应用的 LLM merge 数，超出留到下周 */
const MAX_MERGES_PER_BANK = 10;
/** 单 bank 硬超时（毫秒）：超时记 warn 跳过，不再发起新写库 */
const BANK_TIMEOUT_MS = 120000;
/** 候选 content 送 LLM 前的截断长度（对齐巩固分诊） */
const ENTRY_CONTENT_MAX = 200;
/** 存档 detail 截断长度 */
const ARCHIVE_DETAIL_MAX = 500;

const EXACT_DETAIL = 'M3 离线精确去重';
const LLM_DETAIL = 'M3 离线近似合并';

export interface OfflineDedupResult {
  bankId: string;
  /** 精确文本去重合并掉的条数 */
  exactMerged: number;
  /** LLM 近似分诊实际应用的 merge 数 */
  llmMerged: number;
  /** 候选不足，跳过 LLM 环节 */
  skipped: boolean;
  /** 超过 120s 硬超时，中途跳过（已完成事务保留） */
  timedOut?: boolean;
}

/** 超时标志：置 true 后不再发起任何写库 */
interface DedupRunState {
  aborted: boolean;
}

class OfflineDedupTimeoutError extends Error {
  constructor() {
    super('offline dedup bank timeout');
  }
}

interface FactCandidate {
  id: string;
  content: string;
  occurredAt: Date | null;
  createdAt: Date;
}

interface FactGroupRow {
  id: string;
  content: string;
  createdAt: Date;
}

function subjectOf(text: string): string {
  return sanitizeUtf8(text).slice(0, 50);
}

/**
 * M3 离线批量去重合并：
 * 1. 精确文本去重（无 LLM）：同 bank 90 天内 content 完全相同的组保留最新一条，
 *    其余转存 invalidated_memory_units + 删除 + 写 belief_events supersede 账本。
 * 2. LLM 近似分诊（限量）：近 90 天前 60 条走 aiService.triage，仅应用 merge 决策。
 * 每 bank 120s 硬超时保护：超时置 aborted 标志，不再发起后续写库，
 * 已完成的事务成果保留、未开始的丢弃。
 */
@Injectable()
export class OfflineDedupService {
  private readonly logger = new Logger(OfflineDedupService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
  ) {}

  /** 对单个 bank 执行离线去重合并（120s 硬超时保护） */
  async runForBank(bankId: string): Promise<OfflineDedupResult> {
    const state: DedupRunState = { aborted: false };
    const result: OfflineDedupResult = {
      bankId,
      exactMerged: 0,
      llmMerged: 0,
      skipped: false,
      timedOut: false,
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        state.aborted = true;
        reject(new OfflineDedupTimeoutError());
      }, BANK_TIMEOUT_MS);
    });
    try {
      await Promise.race([
        this.processBank(bankId, state, result),
        timeoutPromise,
      ]);
    } catch (error) {
      if (error instanceof OfflineDedupTimeoutError) {
        result.timedOut = true;
        this.logger.warn(`记忆库 ${bankId} 离线去重超时跳过`);
      } else {
        throw error;
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return result;
  }

  private async processBank(
    bankId: string,
    state: DedupRunState,
    result: OfflineDedupResult,
  ): Promise<void> {
    await this.exactDedup(bankId, state, result);
    if (state.aborted) return;
    await this.llmMerge(bankId, state, result);
  }

  /** 精确文本去重：同 content 重复组保留最新一条，其余存档+删除+账本（事务原子） */
  private async exactDedup(
    bankId: string,
    state: DedupRunState,
    result: OfflineDedupResult,
  ): Promise<void> {
    const cutoff = new Date(Date.now() - WINDOW_DAYS * 86400000);
    const dupContents = await this.db
      .select({ content: worldFacts.content })
      .from(worldFacts)
      .where(and(eq(worldFacts.bankId, bankId), gte(worldFacts.createdAt, cutoff)))
      .groupBy(worldFacts.content)
      .having(sql`count(*) > 1`);
    if (dupContents.length === 0) return;
    this.logger.log(
      `记忆库 ${bankId} 发现 ${dupContents.length} 组精确重复事实，开始离线合并`,
    );
    const skillSourceIds: Set<string> = await loadSkillSourceIds(this.db, [
      bankId,
    ]);

    for (const dup of dupContents) {
      if (state.aborted) return;
      const groupRows: FactGroupRow[] = await this.db
        .select({
          id: worldFacts.id,
          content: worldFacts.content,
          createdAt: worldFacts.createdAt,
        })
        .from(worldFacts)
        .where(
          and(
            eq(worldFacts.bankId, bankId),
            eq(worldFacts.content, dup.content),
            gte(worldFacts.createdAt, cutoff),
          ),
        )
        .orderBy(desc(worldFacts.createdAt));
      if (groupRows.length < 2) continue;
      // 技能卡来源记忆不得被删除或改写：整组剔除后再判定
      const eligible: FactGroupRow[] = groupRows.filter(
        (row: FactGroupRow) => !skillSourceIds.has(row.id),
      );
      if (eligible.length < 2) continue;
      const keeper = eligible[0];
      const drops = eligible.slice(1);

      await this.db.transaction(async (tx) => {
        for (const drop of drops) {
          const dropLinks = await captureAndDeleteLinks(tx, bankId, drop.id);
          const dropPreimage = await capturePreimage(tx, 'world_facts', drop.id);
          await tx.insert(invalidatedMemoryUnits).values({
            bankId,
            sourceTable: 'world_facts',
            sourceId: drop.id,
            content: drop.content,
            reason: 'duplicate',
            detail: EXACT_DETAIL,
            causalLinks: dropLinks,
            preimage: dropPreimage,
          });
          await tx.delete(worldFacts).where(eq(worldFacts.id, drop.id));
          await tx.insert(beliefEvents).values({
            bankId,
            subject: subjectOf(drop.content),
            eventType: 'supersede',
            oldId: drop.id,
            oldHash: sha256Hex(drop.content),
            newId: keeper.id,
            newHash: sha256Hex(keeper.content),
            preimage: sanitizeUtf8(drop.content),
            detail: EXACT_DETAIL,
          });
        }
      });
      result.exactMerged += drops.length;
      this.logger.log(
        `记忆库 ${bankId} 精确去重：${drops.length} 条合并至 ${keeper.id}`,
      );
    }
  }

  /**
   * LLM 近似分诊：近 90 天前 60 条走 aiService.triage，仅应用 merge 决策
   * （duplicate/stale 由巩固分诊负责，此处忽略）。经 aiService 调用时
   * token/耗时已按实例映射 phase 计量，此处不重复 recordLlmCall，
   * 仅在日志记录运行耗时与合并数。
   */
  private async llmMerge(
    bankId: string,
    state: DedupRunState,
    result: OfflineDedupResult,
  ): Promise<void> {
    const cutoff = new Date(Date.now() - WINDOW_DAYS * 86400000);
    const rows: FactCandidate[] = await this.db
      .select({
        id: worldFacts.id,
        content: worldFacts.content,
        occurredAt: worldFacts.occurredAt,
        createdAt: worldFacts.createdAt,
      })
      .from(worldFacts)
      .where(
        and(
          eq(worldFacts.bankId, bankId),
          gte(worldFacts.createdAt, cutoff),
          skillSourceExclusionSql(bankId),
        ),
      )
      .orderBy(desc(worldFacts.createdAt))
      .limit(LLM_CANDIDATE_LIMIT);

    if (rows.length < MIN_LLM_CANDIDATES) {
      result.skipped = true;
      this.logger.log(
        `记忆库 ${bankId} 近 ${WINDOW_DAYS} 天事实候选 ${rows.length} 条，` +
          `不足 ${MIN_LLM_CANDIDATES} 条，跳过离线近似合并（省 LLM 调用）`,
      );
      return;
    }
    if (state.aborted) return;

    const memoryEntries: string = rows
      .map((row: FactCandidate) => {
        const occurred = row.occurredAt
          ? row.occurredAt.toISOString().slice(0, 10)
          : null;
        const stated = row.createdAt.toISOString().slice(0, 10);
        const datePart: string = formatMemoryDateLabel(occurred, stated);
        return `[${row.id}] (world_fact) ${datePart}${row.content.slice(
          0,
          ENTRY_CONTENT_MAX,
        )}`;
      })
      .join('\n');

    const startedAt = Date.now();
    const decisions = await this.aiService.triage(memoryEntries);
    const durationMs = Date.now() - startedAt;
    if (state.aborted) return;

    const candidateIds: Set<string> = new Set(
      rows.map((row: FactCandidate) => row.id),
    );
    const contentById = new Map<string, string>(
      rows.map((row: FactCandidate) => [row.id, row.content] as const),
    );
    const seenDropIds: Set<string> = new Set();
    let applied = 0;
    for (const decision of decisions) {
      if (state.aborted || applied >= MAX_MERGES_PER_BANK) break;
      if (decision.verdict !== 'merge') continue;
      if (!decision.keepId || !decision.dropId) continue;
      if (decision.keepId === decision.dropId) continue;
      if (
        !candidateIds.has(decision.keepId) ||
        !candidateIds.has(decision.dropId)
      ) {
        continue;
      }
      if (seenDropIds.has(decision.dropId)) continue;
      if (decision.mergedContent.trim().length === 0) continue;

      const mergedOk = await this.db.transaction(async (tx) => {
        // 写回前重查 keep 行：不存在或已被并发修改则放弃该决策
        const keepRows = await tx
          .select({ content: worldFacts.content })
          .from(worldFacts)
          .where(eq(worldFacts.id, decision.keepId));
        if (keepRows.length === 0) return false;
        if (keepRows[0].content !== contentById.get(decision.keepId)) {
          return false;
        }
        const mergeLinks = await captureAndDeleteLinks(tx, bankId, decision.dropId);
        const mergePreimage = await capturePreimage(tx, 'world_facts', decision.dropId);
        const dropDeleted = await tx
          .delete(worldFacts)
          .where(eq(worldFacts.id, decision.dropId))
          .returning({
            id: worldFacts.id,
            content: worldFacts.content,
            entities: worldFacts.entities,
          });
        if (dropDeleted.length === 0) return false;
        const original = dropDeleted[0];

        const mergedContent = sanitizeUtf8(decision.mergedContent);
        const mergedFactEntities: string[] = await mergedEntities(
          tx,
          bankId,
          'world_facts',
          decision.keepId,
          mergedContent,
          coerceStringArray(original.entities),
        );
        await tx
          .update(worldFacts)
          .set({
            content: mergedContent,
            bm25Terms: bm25TermsOf(mergedContent),
            entities: mergedFactEntities,
            entitiesBackfilledAt: new Date(),
          })
          .where(eq(worldFacts.id, decision.keepId));
        await tx.insert(invalidatedMemoryUnits).values({
          bankId,
          sourceTable: 'world_facts',
          sourceId: original.id,
          content: original.content,
          reason: 'merge',
          detail: `M3 离线近似合并 → ${decision.keepId}: ${decision.reason}`.slice(
            0,
            ARCHIVE_DETAIL_MAX,
          ),
          causalLinks: mergeLinks,
          preimage: mergePreimage,
        });
        await tx.insert(beliefEvents).values({
          bankId,
          subject: subjectOf(mergedContent),
          eventType: 'supersede',
          oldId: original.id,
          oldHash: sha256Hex(original.content),
          newId: decision.keepId,
          newHash: sha256Hex(mergedContent),
          preimage: sanitizeUtf8(original.content),
          detail: LLM_DETAIL,
        });
        return true;
      });
      seenDropIds.add(decision.dropId);
      if (mergedOk) {
        applied += 1;
        result.llmMerged += 1;
      }
    }
    this.logger.log(
      `记忆库 ${bankId} 离线近似合并：triage 耗时 ${durationMs}ms，` +
        `应用 ${applied} 个 merge（单次上限 ${MAX_MERGES_PER_BANK}）`,
    );
  }
}

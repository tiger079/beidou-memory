import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  consolidationRuns,
  contentRefs,
  invalidatedMemoryUnits,
  retainAudit,
  worldFacts,
} from '@server/database/schema';
import { chunkText } from '../memory/chunk-text';
import {
  captureAndDeleteLinks,
  capturePreimage,
} from '../memory/memory-archive.shared';
import { RetainService } from '../memory/retain.service';
import type {
  PageResult,
  RetainAudit,
  RetryDegradedResult,
  RetryDegradedRowResult,
  SourceTimelineEvent,
  SourceTimelineResponse,
  SourceTimelineSummary,
} from '@shared/api.interface';
import { toIso } from './serialize.util';

const RETRY_CHUNK_MAX = 2500;
/** 单次点击最多重试的块数（每块一次完整 LLM 提取约 24s，十余块必超前端 300s 超时）；
 * 超出部分不执行，由下次点击继续，避免用户看到超时但服务端继续写库 */
const RETRY_MAX_CHUNKS = 5;
const ARCHIVE_DETAIL_MAX = 200;

export interface AuditListFilter {
  /** 时间窗起点（含） */
  from?: Date;
  /** 时间窗终点（含） */
  to?: Date;
  /** 通道：openapi / mcp / console / other；'all' 或缺省不筛选 */
  channel?: string;
}

/**
 * 通道由 retain_audit.source 前缀派生（source 是自由文本，无法加 CHECK）：
 * openapi* / mcp* / console* 归各自通道，其余全部算 other。
 * other 用 NOT(已知三前缀) 表达，避免自由文本落进多个通道。
 */
function auditChannelCondition(channel: string | undefined): SQL | null {
  if (channel === undefined || channel === '' || channel === 'all') return null;
  const known: SQL = sql`(${ilike(retainAudit.source, 'openapi%')} or ${ilike(
    retainAudit.source,
    'mcp%',
  )} or ${ilike(retainAudit.source, 'console%')})`;
  switch (channel) {
    case 'openapi':
      return ilike(retainAudit.source, 'openapi%');
    case 'mcp':
      return ilike(retainAudit.source, 'mcp%');
    case 'console':
      return ilike(retainAudit.source, 'console%');
    case 'other':
      return sql`not ${known}`;
    default:
      return null;
  }
}

interface DegradedCandidate {
  source: string;
  factId: string;
  content: string;
  occurredAt: Date | null;
  duplicateIds: string[];
}

interface DegradedFactRow {
  id: string;
  refId: string | null;
  source: string;
  content: string;
  occurredAt: Date | null;
}

interface MatchedDegraded {
  source: string;
  factId: string;
  refId: string | null;
  legacyContent: string | null;
  occurredAt: Date | null;
  duplicateIds: string[];
}

/** 降级审计 detail 里的 content_refs 标识（M5：refId=uuid） */
function extractRefId(detail: string | null): string | null {
  if (!detail) return null;
  const matched = /refId=([0-9a-fA-F-]{36})/u.exec(detail);
  return matched ? matched[1] : null;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly retainService: RetainService,
  ) {}

  /** 来源变更历史：该来源的写入轨迹 + 库级巩固运行与撤回存档，按时间倒序 */
  async timeline(bankId: string, source: string): Promise<SourceTimelineResponse> {
    const auditWhere = and(
      eq(retainAudit.bankId, bankId),
      eq(retainAudit.source, source),
    );
    const statusRows = await this.db
      .select({ status: retainAudit.status, count: count() })
      .from(retainAudit)
      .where(auditWhere)
      .groupBy(retainAudit.status);
    const retains = statusRows.reduce(
      (sum: number, row: { count: number }) => sum + row.count,
      0,
    );
    const degraded =
      statusRows.find((row: { status: string }) => row.status === 'degraded')
        ?.count ?? 0;
    const inFlight = statusRows
      .filter((row: { status: string }) =>
        ['processing', 'extracting'].includes(row.status),
      )
      .reduce((sum: number, row: { count: number }) => sum + row.count, 0);

    const auditRows = await this.db
      .select({
        status: retainAudit.status,
        detail: retainAudit.detail,
        createdAt: retainAudit.createdAt,
      })
      .from(retainAudit)
      .where(auditWhere)
      .orderBy(desc(retainAudit.createdAt))
      .limit(100);

    const runCountRows = await this.db
      .select({ count: count() })
      .from(consolidationRuns)
      .where(eq(consolidationRuns.bankId, bankId));
    const runRows = await this.db
      .select({
        candidates: consolidationRuns.candidates,
        merged: consolidationRuns.merged,
        invalidated: consolidationRuns.invalidated,
        detail: consolidationRuns.detail,
        createdAt: consolidationRuns.createdAt,
      })
      .from(consolidationRuns)
      .where(eq(consolidationRuns.bankId, bankId))
      .orderBy(desc(consolidationRuns.createdAt))
      .limit(50);

    const invalidatedCountRows = await this.db
      .select({ count: count() })
      .from(invalidatedMemoryUnits)
      .where(eq(invalidatedMemoryUnits.bankId, bankId));
    const invalidatedRows = await this.db
      .select({
        sourceTable: invalidatedMemoryUnits.sourceTable,
        reason: invalidatedMemoryUnits.reason,
        detail: invalidatedMemoryUnits.detail,
        createdAt: invalidatedMemoryUnits.createdAt,
      })
      .from(invalidatedMemoryUnits)
      .where(eq(invalidatedMemoryUnits.bankId, bankId))
      .orderBy(desc(invalidatedMemoryUnits.createdAt))
      .limit(50);

    const events: SourceTimelineEvent[] = [];
    for (const row of auditRows) {
      events.push({
        type: 'retain',
        at: toIso(row.createdAt),
        title: `写入 ${row.status}`,
        detail: (row.detail ?? '').slice(0, 200) || null,
      });
    }
    for (const row of runRows) {
      events.push({
        type: 'consolidation',
        at: toIso(row.createdAt),
        title: `巩固运行 候选 ${row.candidates} 合并 ${row.merged} 撤回 ${row.invalidated}`,
        detail: (row.detail ?? '').slice(0, 200) || null,
      });
    }
    for (const row of invalidatedRows) {
      events.push({
        type: 'invalidated',
        at: toIso(row.createdAt),
        title: `撤回存档 ${row.sourceTable} ${row.reason}`,
        detail: (row.detail ?? '').slice(0, 200) || null,
      });
    }
    events.sort(
      (a: SourceTimelineEvent, b: SourceTimelineEvent) =>
        b.at.localeCompare(a.at),
    );

    const summary: SourceTimelineSummary = {
      retains,
      degraded,
      inFlight,
      consolidations: runCountRows[0]?.count ?? 0,
      invalidated: invalidatedCountRows[0]?.count ?? 0,
    };
    return { source, events, summary };
  }

  async list(
    bankId: string,
    page: number,
    pageSize: number,
    status?: string,
    filter?: AuditListFilter,
  ): Promise<PageResult<RetainAudit>> {
    const conditions: SQL[] = [eq(retainAudit.bankId, bankId)];
    if (status) conditions.push(eq(retainAudit.status, status));
    if (filter?.from !== undefined) {
      conditions.push(gte(retainAudit.createdAt, filter.from));
    }
    if (filter?.to !== undefined) {
      conditions.push(lte(retainAudit.createdAt, filter.to));
    }
    const channelCondition: SQL | null = auditChannelCondition(filter?.channel);
    if (channelCondition !== null) conditions.push(channelCondition);
    const where = and(...conditions);
    const countRows = await this.db
      .select({ count: count() })
      .from(retainAudit)
      .where(where);
    const total = countRows[0]?.count ?? 0;
    const rows = await this.db
      .select()
      .from(retainAudit)
      .where(where)
      .orderBy(desc(retainAudit.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const items: RetainAudit[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      source: row.source,
      rawDigest: row.rawDigest,
      hash: row.hash,
      status: row.status,
      detail: row.detail,
      createdAt: toIso(row.createdAt),
    }));
    return { items, total, page, pageSize };
  }

  async retryDegraded(bankId: string): Promise<RetryDegradedResult> {
    const candidates: DegradedCandidate[] = await this.findCandidates(bankId);
    if (candidates.length === 0) {
      return { processed: null, remaining: 0, stillDegraded: false };
    }
    const target: DegradedCandidate = candidates[0];

    if (target.duplicateIds.length > 0) {
      await this.archiveAndDeleteFacts(
        bankId,
        target.duplicateIds,
        `降级重试：清理重复降级原文 → ${target.source}`,
      );
      this.logger.warn(
        `清理重复降级原文 ${target.duplicateIds.length} 条: ${target.source}`,
      );
    }

    const chunks: string[] = chunkText(target.content, RETRY_CHUNK_MAX);
    // 预算按「不同块」计：同一文本重复出现的块只处理一次，其余直接计 skipped。
    // 若按数组下标固定 slice，重复块会占满名额，真正未处理的不同块永远排不进来
    const seenChunkHashes = new Set<string>();
    let distinctBudgetUsed = 0;
    let skippedChunks = 0;
    let stillDegraded = false;
    let facts = 0;
    let experiencesCount = 0;
    let relations = 0;
    const entityNames = new Set<string>();

    let chunksDeferred = 0;
    for (const chunk of chunks) {
      const chunkHash: string = createHash('sha256')
        .update(chunk)
        .digest('hex');
      if (seenChunkHashes.has(chunkHash)) {
        skippedChunks += 1;
        continue;
      }
      if (distinctBudgetUsed >= RETRY_MAX_CHUNKS) {
        chunksDeferred += 1;
        seenChunkHashes.add(chunkHash);
        continue;
      }
      seenChunkHashes.add(chunkHash);
      distinctBudgetUsed += 1;
      const done = await this.db
        .select({ id: retainAudit.id, status: retainAudit.status })
        .from(retainAudit)
        .where(
          and(
            eq(retainAudit.bankId, bankId),
            eq(retainAudit.hash, chunkHash),
            inArray(retainAudit.status, ['ok', 'degraded']),
          ),
        )
        .orderBy(desc(retainAudit.createdAt))
        .limit(1);
      // 已成功的块计 skipped（含重复文本块）；仅历史降级块才需重试
      const doneRow = done[0];
      if (doneRow !== undefined && doneRow.status === 'ok') {
        skippedChunks += 1;
        continue;
      }
      const result = await this.retainService.retain({
        bankId,
        content: chunk,
        source: target.source,
        occurredAt: target.occurredAt
          ? target.occurredAt.toISOString()
          : undefined,
        skipIntegration: true,
      });
      if (result.degraded) {
        stillDegraded = true;
        this.logger.warn(`重试仍降级，保留原文待下次再试: ${target.source}`);
        break;
      }
      // 本块命中历史成功行（重复文本块）：计 skipped，不重复累加提取产物
      if (result.priorAuditId !== undefined) {
        skippedChunks += 1;
        continue;
      }
      facts += result.extracted.facts.length;
      experiencesCount += result.extracted.experiences.length;
      relations += result.extracted.relations.length;
      for (const name of result.extracted.entities) {
        entityNames.add(name);
      }
    }

    if (!stillDegraded && chunksDeferred === 0) {
      await this.archiveAndDeleteFacts(
        bankId,
        [target.factId],
        `降级重试：分块重试成功，清理占位原文 → ${target.source}`,
      );
    }

    const processed: RetryDegradedRowResult = {
      source: target.source,
      chunkCount: chunks.length,
      skippedChunks,
      // 本轮未执行的块数：>0 表示该条尚未处理完，需再次点击继续
      deferredChunks: chunksDeferred,
      facts,
      experiences: experiencesCount,
      entities: entityNames.size,
      relations,
    };
    return {
      processed,
      remaining: candidates.length,
      stillDegraded,
    };
  }

  /**
   * 降级重试删行前存边 + 存前像并写撤回存档（对齐 v1.23.0 三条撤回路径）：
   * 避免 memory_links 留下悬空端点，且删除可经还原接口重建。
   */
  private async archiveAndDeleteFacts(
    bankId: string,
    factIds: string[],
    detail: string,
  ): Promise<void> {
    const archiveDetail: string = detail.slice(0, ARCHIVE_DETAIL_MAX);
    await this.db.transaction(async (tx) => {
      for (const factId of factIds) {
        const links = await captureAndDeleteLinks(tx, bankId, factId);
        const preimage = await capturePreimage(tx, 'world_facts', factId);
        const deleted = await tx
          .delete(worldFacts)
          .where(eq(worldFacts.id, factId))
          .returning({ id: worldFacts.id, content: worldFacts.content });
        if (deleted.length === 0) continue;
        await tx.insert(invalidatedMemoryUnits).values({
          bankId,
          sourceTable: 'world_facts',
          sourceId: deleted[0].id,
          content: deleted[0].content,
          reason: 'degraded_retry',
          detail: archiveDetail,
          causalLinks: links,
          preimage,
        });
      }
    });
  }

  private async findCandidates(bankId: string): Promise<DegradedCandidate[]> {
    const degradedAudits = await this.db
      .select()
      .from(retainAudit)
      .where(
        and(
          eq(retainAudit.bankId, bankId),
          or(
            eq(retainAudit.status, 'degraded'),
            and(
              eq(retainAudit.status, 'ok'),
              sql`${retainAudit.detail} LIKE '%degradedChunks=%'`,
            ),
          ),
        ),
      )
      .orderBy(asc(retainAudit.createdAt));
    if (degradedAudits.length === 0) return [];
    const sources: string[] = [
      ...new Set(degradedAudits.map((a: { source: string }) => a.source)),
    ];
    const factRows: DegradedFactRow[] = await this.db
      .select({
        id: worldFacts.id,
        refId: worldFacts.refId,
        source: worldFacts.source,
        content: worldFacts.content,
        occurredAt: worldFacts.occurredAt,
      })
      .from(worldFacts)
      .where(
        and(eq(worldFacts.bankId, bankId), inArray(worldFacts.source, sources)),
      )
      .orderBy(asc(worldFacts.createdAt));
    const refRows = await this.db
      .select({ id: contentRefs.id, contentHash: contentRefs.contentHash })
      .from(contentRefs)
      .where(eq(contentRefs.bankId, bankId));
    const hashByRef = new Map<string, string | null>();
    refRows.forEach((row: { id: string; contentHash: string | null }) => {
      hashByRef.set(row.id, row.contentHash);
    });

    const claimed = new Set<string>();
    const matchedRows: MatchedDegraded[] = [];
    for (const audit of degradedAudits) {
      const hintedRefId: string | null = extractRefId(audit.detail);
      const pool: DegradedFactRow[] = factRows.filter(
        (f: DegradedFactRow) => !claimed.has(f.id) && f.source === audit.source,
      );
      const byRef: DegradedFactRow[] =
        hintedRefId === null
          ? []
          : pool.filter((f: DegradedFactRow) => f.refId === hintedRefId);
      const candidates: DegradedFactRow[] =
        byRef.length > 0
          ? byRef
          : pool.filter(
              (f: DegradedFactRow) =>
                f.refId !== null ||
                f.content.slice(0, 200) === audit.rawDigest,
            );
      const target = candidates[0];
      if (target === undefined) continue;
      claimed.add(target.id);
      const contentHash: string | null =
        target.refId === null ? null : hashByRef.get(target.refId) ?? null;
      const duplicateIds: string[] = [];
      for (const other of pool) {
        if (other.id === target.id) continue;
        if (target.refId === null) {
          const legacyDup: boolean =
            other.refId === null &&
            other.content.slice(0, 200) === audit.rawDigest;
          if (legacyDup) duplicateIds.push(other.id);
          continue;
        }
        if (other.refId === null) continue;
        const otherHash: string | null = hashByRef.get(other.refId) ?? null;
        const sameContent: boolean =
          contentHash === null
            ? other.refId === target.refId
            : otherHash === contentHash;
        if (sameContent) duplicateIds.push(other.id);
      }
      for (const id of duplicateIds) claimed.add(id);
      matchedRows.push({
        source: audit.source,
        factId: target.id,
        refId: target.refId,
        legacyContent: target.refId === null ? target.content : null,
        occurredAt: target.occurredAt,
        duplicateIds,
      });
    }
    if (matchedRows.length === 0) return [];

    const refIds: string[] = [];
    for (const item of matchedRows) {
      if (item.refId !== null) refIds.push(item.refId);
    }
    const fulltextByRef = new Map<string, string>();
    if (refIds.length > 0) {
      const fulltextRows = await this.db
        .select({ id: contentRefs.id, fulltext: contentRefs.fulltext })
        .from(contentRefs)
        .where(inArray(contentRefs.id, refIds));
      fulltextRows.forEach((row: { id: string; fulltext: string }) => {
        fulltextByRef.set(row.id, row.fulltext);
      });
    }

    const candidates: DegradedCandidate[] = [];
    for (const item of matchedRows) {
      const content: string =
        item.refId === null
          ? item.legacyContent ?? ''
          : fulltextByRef.get(item.refId) ?? '';
      if (content.length === 0) continue;
      candidates.push({
        source: item.source,
        factId: item.factId,
        content,
        occurredAt: item.occurredAt,
        duplicateIds: item.duplicateIds,
      });
    }
    return candidates;
  }
}


/**
 * L5 一致性巡检（矛盾对检测）：
 * 预筛（同库 world_facts 90 天窗口内 embedding 距离落在中间带的对）→
 * LLM 逐对三分类判定（contradiction/difference/complement）→
 * contradiction 对落 contradiction_pairs（pending）→ 控制台人工裁决。
 * 红线：不删除、不降权、不修改任何记忆行，对召回/retain/reflect/巩固零影响。
 */
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  beliefEvents,
  contradictionPairs,
  worldFacts,
} from '@server/database/schema';
import type {
  ContradictionAction,
  ContradictionPairStatus,
  ContradictionPairView,
  ContradictionResolveResult,
  ContradictionRunResult,
  ContradictionStats,
  PageResult,
} from '@shared/api.interface';
import { AiService, type ContradictDecision } from './ai.service';
import {
  prescreenPairs,
  readContradictionParams,
  type ContradictionParams,
  type PrescreenPair,
} from './contradiction-prescreen';
import { sha256Hex, shanghaiWeekStart } from './memory-primitives';
import { sanitizeUtf8 } from './text-sanitize';

/** 判定端口：只要实现它就能驱动整个巡检（单测直接传确定性假实现） */
export interface ContradictionJudge {
  judgeContradict(pairsText: string): Promise<ContradictDecision[]>;
}

/** 摘录截断长度（落库快照） */
const EXCERPT_MAX = 300;

class ContradictionTimeoutError extends Error {
  constructor() {
    super('contradiction scan bank timeout');
  }
}

function subjectOf(text: string): string {
  return sanitizeUtf8(text).slice(0, 50);
}

function occurredLabel(value: Date | string | null): string {
  if (value === null || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `发生于 ${d.toISOString().slice(0, 10)} `;
}

@Injectable()
export class ContradictionService {
  private readonly logger = new Logger(ContradictionService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    @Inject(AiService) private readonly ai: ContradictionJudge,
  ) {}

  /** 对单个 bank 执行一次矛盾巡检（预筛→LLM 判定→落库），120s 硬超时保护 */
  async scanBank(bankId: string): Promise<ContradictionRunResult> {
    const params: ContradictionParams = readContradictionParams();
    const result: ContradictionRunResult = {
      bankId,
      candidatePool: 0,
      pairsPrescreened: 0,
      pairsJudged: 0,
      contradictionsFound: 0,
      skipped: false,
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new ContradictionTimeoutError());
      }, params.bankTimeoutMs);
    });
    try {
      await Promise.race([
        this.processBank(bankId, params, result),
        timeoutPromise,
      ]);
    } catch (error) {
      if (error instanceof ContradictionTimeoutError) {
        result.timedOut = true;
        this.logger.warn(
          `记忆库 ${bankId} L5 矛盾巡检超时跳过（已判定 ${result.pairsJudged} 对）`,
        );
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
    params: ContradictionParams,
    result: ContradictionRunResult,
  ): Promise<void> {
    // 预筛：近重复带（高置信矛盾来源）+ 中间相似带，两段带规则见 contradiction-prescreen.ts
    const poolRows: PrescreenPair[] = await prescreenPairs(
      this.db,
      bankId,
      params,
    );
    result.candidatePool = poolRows.length;

    if (poolRows.length < params.minPool) {
      result.skipped = true;
      this.logger.log(
        `记忆库 ${bankId} L5 矛盾巡检：候选池 ${poolRows.length} 对` +
            `（取样 ${params.sampleRows} 行，截断上限 ${params.maxPairs} 对），` +
            `不足 ${params.minPool}，跳过 LLM 判定`,
      );
      return;
    }

    // 已落库对不再送 LLM（无序对幂等）：只反查本批候选涉及的 id，不全量载入历史对
    const poolIds: string[] = [
      ...new Set(
        poolRows.flatMap((pair: PrescreenPair) => [pair.aId, pair.bId]),
      ),
    ];
    const existingRows = await this.db
      .select({
        aId: contradictionPairs.sideAId,
        bId: contradictionPairs.sideBId,
      })
      .from(contradictionPairs)
      .where(
        and(
          eq(contradictionPairs.bankId, bankId),
          or(
            inArray(contradictionPairs.sideAId, poolIds),
            inArray(contradictionPairs.sideBId, poolIds),
          ),
        ),
      );
    const existingKeys: Set<string> = new Set(
      existingRows.map(
        (row: { aId: string; bId: string }) =>
          [row.aId, row.bId].sort().join('|'),
      ),
    );
    const freshPairs = poolRows.filter(
      (pair: PrescreenPair) =>
        !existingKeys.has([pair.aId, pair.bId].sort().join('|')),
    );
    if (freshPairs.length === 0) {
      result.skipped = true;
      this.logger.log(
        `记忆库 ${bankId} L5 矛盾巡检：候选 ${poolRows.length} 对均已在库，跳过`,
      );
      return;
    }
    this.logger.log(
      `记忆库 ${bankId} L5 矛盾巡检成本路径：候选池 ${poolRows.length} 对（取样 ` +
        `${params.sampleRows} 行）→ 去重后送判 ${freshPairs.length} 对，` +
        `分批 ${Math.ceil(freshPairs.length / params.batchSize)} 次 LLM 判定`,
    );
    result.pairsPrescreened = freshPairs.length;

    // 分批送 LLM 判定
    const idSet = new Set<string>();
    for (const pair of freshPairs) {
      idSet.add(pair.aId);
      idSet.add(pair.bId);
    }
    const contentRows = await this.db
      .select({ id: worldFacts.id, content: worldFacts.content })
      .from(worldFacts)
      .where(inArray(worldFacts.id, Array.from(idSet)));
    const fullContentById = new Map<string, string>(
      contentRows.map((row: { id: string; content: string }) => [
        row.id,
        row.content,
      ] as const),
    );

    const startedAt = Date.now();
    let inserted = 0;
    for (
      let offset = 0;
      offset < freshPairs.length;
      offset += params.batchSize
    ) {
      const batch = freshPairs.slice(offset, offset + params.batchSize);
      const pairsText = batch
        .map((pair: PrescreenPair, idx: number) => {
          const seq = offset + idx + 1;
          return [
            `【对 ${seq}】`,
            `A id=${pair.aId} (world_facts) ${occurredLabel(pair.aOccurredAt)}${pair.aContent.slice(0, 200)}`,
            `B id=${pair.bId} (world_facts) ${occurredLabel(pair.bOccurredAt)}${pair.bContent.slice(0, 200)}`,
          ].join('\n');
        })
        .join('\n');

      const decisions: ContradictDecision[] = await this.ai.judgeContradict(pairsText);
      result.pairsJudged += decisions.length;

      for (const decision of decisions) {
        if (decision.verdict !== 'contradiction') continue;
        const pair = batch.find(
          (p: PrescreenPair) => p.aId === decision.aId && p.bId === decision.bId,
        );
        if (!pair) continue;
        const sideAExcerpt = sanitizeUtf8(
          (fullContentById.get(pair.aId) ?? pair.aContent).slice(0, EXCERPT_MAX),
        );
        const sideBExcerpt = sanitizeUtf8(
          (fullContentById.get(pair.bId) ?? pair.bContent).slice(0, EXCERPT_MAX),
        );
        const insertedRows = await this.db
          .insert(contradictionPairs)
          .values({
            bankId,
            sideAId: pair.aId,
            sideANetwork: 'world_facts',
            sideBId: pair.bId,
            sideBNetwork: 'world_facts',
            sideAExcerpt,
            sideBExcerpt,
            llmReason: sanitizeUtf8(decision.reason),
            status: 'pending',
          })
          .onConflictDoNothing()
          .returning({ id: contradictionPairs.id });
        if (insertedRows.length > 0) inserted += 1;
      }
    }
    result.contradictionsFound = inserted;
    this.logger.log(
      `记忆库 ${bankId} L5 矛盾巡检：候选池 ${poolRows.length} 对 → 送判定 ${freshPairs.length} 对` +
        `（${Math.ceil(freshPairs.length / params.batchSize)} 批）→ 判定 ${result.pairsJudged} 对` +
        `→ 新增矛盾对 ${inserted}，耗时 ${Date.now() - startedAt}ms`,
    );
  }

  /**
   * 人工裁决：keep_a/keep_b 写 belief_events supersede 账本（审计记录），
   * 不删除不修改任何记忆行；dismiss 仅标记该对并非实质矛盾。
   */
  async resolve(
    pairId: string,
    bankId: string,
    action: ContradictionAction,
    userId: string,
  ): Promise<ContradictionResolveResult> {
    const rows = await this.db
      .select()
      .from(contradictionPairs)
      .where(
        and(eq(contradictionPairs.id, pairId), eq(contradictionPairs.bankId, bankId)),
      );
    if (rows.length === 0) throw new NotFoundException('矛盾对不存在');
    const pair = rows[0];
    if (pair.status !== 'pending') {
      throw new ConflictException('该矛盾对已裁决过');
    }

    let supersededId: string | null = null;
    let keptId: string | null = null;
    let status: ContradictionResolveResult['status'] = 'dismissed';
    if (action === 'keep_a') {
      keptId = pair.sideAId;
      supersededId = pair.sideBId;
      status = 'keep_a';
    } else if (action === 'keep_b') {
      keptId = pair.sideBId;
      supersededId = pair.sideAId;
      status = 'keep_b';
    }

    await this.db.transaction(async (tx) => {
      if (supersededId && keptId) {
        // 双侧源记忆仍在时用完整原文，已被清理则用落库摘录 / id 占位
        const bothRows = await tx
          .select({ id: worldFacts.id, content: worldFacts.content })
          .from(worldFacts)
          .where(inArray(worldFacts.id, [supersededId, keptId]));
        const contentMap = new Map<string, string>(
          bothRows.map((row: { id: string; content: string }) => [
            row.id,
            row.content,
          ] as const),
        );
        const keptContent =
          contentMap.get(keptId) ??
          (keptId === pair.sideAId ? pair.sideAExcerpt : pair.sideBExcerpt);
        const sourceRows = [{ content: contentMap.get(supersededId) }];
        const preimage = sanitizeUtf8(
          sourceRows[0].content !== undefined
            ? sourceRows[0].content
            : (supersededId === pair.sideAId
                ? pair.sideAExcerpt
                : pair.sideBExcerpt),
        );
        await tx.insert(beliefEvents).values({
          bankId,
          subject: subjectOf(preimage),
          eventType: 'supersede',
          oldId: supersededId,
          oldHash: sha256Hex(preimage),
          newId: keptId,
          newHash: sha256Hex(keptContent),
          preimage,
          detail: `L5 矛盾裁决（${action}）→ 保留 ${keptId}：${pair.llmReason ?? ''}`.slice(
            0,
            500,
          ),
        });
      }
      await tx
        .update(contradictionPairs)
        .set({
          status,
          resolvedBy: userId,
          resolvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(eq(contradictionPairs.id, pairId), eq(contradictionPairs.bankId, bankId)),
        );
    });

    this.logger.log(
      `记忆库 ${bankId} 矛盾对 ${pairId} 裁决：${action}（操作人 ${userId}）`,
    );
    return { id: pairId, status, supersededId };
  }

  /** 矛盾对列表（bank 隔离 + 状态过滤，创建时间倒序） */
  async listPairs(
    bankId: string,
    status: ContradictionPairStatus | undefined,
    page: number,
    pageSize: number,
  ): Promise<PageResult<ContradictionPairView>> {
    const where = status
      ? and(eq(contradictionPairs.bankId, bankId), eq(contradictionPairs.status, status))
      : eq(contradictionPairs.bankId, bankId);
    const [rows, totalRows] = await Promise.all([
      this.db
        .select()
        .from(contradictionPairs)
        .where(where)
        .orderBy(desc(contradictionPairs.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db
        .select({ total: sql<number>`cast(count(*) as int)` })
        .from(contradictionPairs)
        .where(where),
    ]);
    const items: ContradictionPairView[] = rows.map(
      (row: typeof contradictionPairs.$inferSelect) => ({
        id: row.id,
        bankId: row.bankId,
        sideAId: row.sideAId,
        sideANetwork: row.sideANetwork,
        sideBId: row.sideBId,
        sideBNetwork: row.sideBNetwork,
        sideAExcerpt: row.sideAExcerpt,
        sideBExcerpt: row.sideBExcerpt,
        llmReason: row.llmReason,
        status: row.status as ContradictionPairStatus,
        resolvedBy: row.resolvedBy,
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      }),
    );
    return {
      items,
      total: Number(totalRows[0]?.total ?? 0),
      page,
      pageSize,
    };
  }

  /** L5 巡检统计（/ops 计量概览扩展，全库） */
  async getStats(): Promise<ContradictionStats> {
    // 本自然周（周一 00:00，业务时区 Asia/Shanghai）起
    const weekStart: Date = shanghaiWeekStart();
    const rows = await this.db
      .select({
        pending: sql<number>`cast(count(*) filter (where status = 'pending') as int)`,
        weekFound: sql<number>`cast(count(*) filter (where _created_at >= ${weekStart.toISOString()}) as int)`,
        resolved: sql<number>`cast(count(*) filter (where status in ('keep_a', 'keep_b', 'dismissed')) as int)`,
      })
      .from(contradictionPairs);
    const row = rows[0];
    return {
      pending: Number(row?.pending ?? 0),
      weekFound: Number(row?.weekFound ?? 0),
      resolved: Number(row?.resolved ?? 0),
    };
  }
}

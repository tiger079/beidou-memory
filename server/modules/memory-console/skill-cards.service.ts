import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type {
  PageResult,
  SkillCardContext,
  SkillCardEvidence,
  SkillCardHistoryEntry,
  SkillCardIo,
  SkillCardProvenance,
  SkillCardRestoreResult,
  SkillCardStatus,
  SkillCardView,
  SkillEventItem,
  SkillVerificationItem,
} from '@shared/api.interface';
import { isSkillCardOrigin, isSkillCardStatus } from '@shared/api.interface';
import { containsPattern } from '@server/common/utils/like-pattern';
import {
  skillCards,
  skillEvents,
} from '@server/database/schema';
import {
  coerceDecisionGuidance,
  coerceExamples,
  coerceParameters,
  coerceProcedure,
} from '../memory/skill-card.util';
import {
  appendSkillCardHistory,
  captureSkillCardSnapshot,
  coerceSkillCardHistory,
} from '../memory/skill-card-history';
import { serializeSkillEvent } from './console-mappers';
import { toIso } from './serialize.util';
import type { PageCursor } from './page-cursor';

/** 技能卡视图行（列表查询投影，含归属校验用的 bankId） */
type SkillCardRow = typeof skillCards.$inferSelect;

function stringArrayOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item: unknown): item is string => typeof item === 'string')
    : [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function toContext(value: unknown): SkillCardContext | null {
  const record = asRecord(value);
  if (record === null) return null;
  const context: SkillCardContext = {};
  if (typeof record.project === 'string') context.project = record.project;
  if (typeof record.env === 'string') context.env = record.env;
  const tools = stringArrayOf(record.tools);
  if (tools.length > 0) context.tools = tools;
  const tags = stringArrayOf(record.tags);
  if (tags.length > 0) context.tags = tags;
  return context;
}

function toIo(value: unknown): SkillCardIo | null {
  const record = asRecord(value);
  if (record === null) return null;
  const io: SkillCardIo = {};
  const inputs = Array.isArray(record.inputs)
    ? record.inputs.flatMap(
        (
          item: unknown,
        ): { name: string; type?: string; required?: boolean }[] => {
          const row = asRecord(item);
          if (row === null || typeof row.name !== 'string') return [];
          const input: { name: string; type?: string; required?: boolean } = {
            name: row.name,
          };
          if (typeof row.type === 'string') input.type = row.type;
          if (typeof row.required === 'boolean') input.required = row.required;
          return [input];
        },
      )
    : [];
  const outputs = Array.isArray(record.outputs)
    ? record.outputs.flatMap(
        (item: unknown): { name: string; type?: string }[] => {
          const row = asRecord(item);
          if (row === null || typeof row.name !== 'string') return [];
          const output: { name: string; type?: string } = { name: row.name };
          if (typeof row.type === 'string') output.type = row.type;
          return [output];
        },
      )
    : [];
  if (inputs.length > 0) io.inputs = inputs;
  if (outputs.length > 0) io.outputs = outputs;
  return io;
}

function toVerification(value: unknown): SkillVerificationItem[] {
  if (!Array.isArray(value)) return [];
  const items: SkillVerificationItem[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (record === null || typeof record.type !== 'string') continue;
    items.push({
      type: record.type,
      ...(typeof record.content === 'string'
        ? { content: record.content }
        : {}),
    });
  }
  return items;
}

function toEvidence(value: unknown): SkillCardEvidence | null {
  const record = asRecord(value);
  if (record === null) return null;
  const evidence: SkillCardEvidence = {};
  const memoryIds = stringArrayOf(record.memoryIds);
  if (memoryIds.length > 0) evidence.memoryIds = memoryIds;
  const episodeIds = stringArrayOf(record.episodeIds);
  if (episodeIds.length > 0) evidence.episodeIds = episodeIds;
  const toolWhitelist = stringArrayOf(record.toolWhitelist);
  if (toolWhitelist.length > 0) evidence.toolWhitelist = toolWhitelist;
  if (typeof record.support === 'number') evidence.support = record.support;
  if (typeof record.gain === 'number') evidence.gain = record.gain;
  return evidence;
}

function toProvenance(value: unknown): SkillCardProvenance | null {
  const record = asRecord(value);
  if (record === null) return null;
  const provenance: SkillCardProvenance = {};
  if (typeof record.candidateId === 'string') {
    provenance.candidateId = record.candidateId;
  }
  const classifier = asRecord(record.classifier);
  if (
    classifier !== null &&
    typeof classifier.action === 'string' &&
    typeof classifier.reason === 'string'
  ) {
    provenance.classifier = {
      action: classifier.action,
      reason: classifier.reason,
    };
  }
  if (typeof record.repairCount === 'number') {
    provenance.repairCount = record.repairCount;
  }
  if (typeof record.rediscovery === 'number') {
    provenance.rediscovery = record.rediscovery;
  }
  return provenance;
}

interface FeedbackCounts {
  up: number;
  down: number;
}

const EMPTY_FEEDBACK: FeedbackCounts = { up: 0, down: 0 };

function toView(
  row: SkillCardRow,
  feedback: FeedbackCounts = EMPTY_FEEDBACK,
): SkillCardView {
  const status: SkillCardStatus = isSkillCardStatus(row.status)
    ? row.status
    : 'candidate';
  return {
    id: row.id,
    bankId: row.bankId,
    name: row.name,
    invocationGuide: row.invocationGuide,
    procedure: coerceProcedure(row.procedureJson),
    parameters: coerceParameters(row.parametersJson),
    examples: coerceExamples(row.examplesJson),
    decisionGuidance: coerceDecisionGuidance(row.decisionGuidanceJson),
    eta: row.eta,
    trialsAttempted: row.trialsAttempted,
    trialsPassed: row.trialsPassed,
    feedbackUp: feedback.up,
    feedbackDown: feedback.down,
    status,
    sourceMemoryIds: Array.isArray(row.sourceMemoryIds)
      ? row.sourceMemoryIds.filter(
          (v: unknown): v is string => typeof v === 'string',
        )
      : [],
    version: row.version,
    contentHistory: coerceSkillCardHistory(row.contentHistory),
    lastUsedAt: row.lastUsedAt ? toIso(row.lastUsedAt) : null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
    // v1.49.0 自动生成扩展字段（旧卡缺省空数组 / null / manual）
    trigger: stringArrayOf(row.triggerJson),
    context: toContext(row.contextJson),
    io: toIo(row.ioJson),
    preconditions: stringArrayOf(row.preconditionsJson),
    verification: toVerification(row.verificationJson),
    evidence: toEvidence(row.evidenceJson),
    invalidators: stringArrayOf(row.invalidatorsJson),
    origin: isSkillCardOrigin(row.origin) ? row.origin : 'manual',
    provenance: toProvenance(row.provenanceJson),
    supersededBy: row.supersededBy ?? null,
  };
}

@Injectable()
export class SkillCardsService {
  private readonly logger = new Logger(SkillCardsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 阶段 1 只读列表：bank 隔离 + 可选状态/关键词过滤 + 分页 */
  async list(
    bankId: string,
    page: number,
    pageSize: number,
    status?: string,
    keyword?: string,
    cursor?: PageCursor,
  ): Promise<PageResult<SkillCardView>> {
    const conditions: (SQL | undefined)[] = [eq(skillCards.bankId, bankId)];
    if (status !== undefined && isSkillCardStatus(status)) {
      conditions.push(eq(skillCards.status, status));
    }
    if (keyword !== undefined && keyword.trim().length > 0) {
      conditions.push(ilike(skillCards.name, containsPattern(keyword)));
    }
    if (cursor) {
      const at = new Date(cursor.createdAt);
      conditions.push(
        or(
          lt(skillCards.createdAt, at),
          and(eq(skillCards.createdAt, at), lt(skillCards.id, cursor.id)),
        ),
      );
    }
    const where = and(...conditions);

    const total = cursor
      ? 0
      : ((await this.db
          .select({ total: count() })
          .from(skillCards)
          .where(where))[0]?.total ?? 0);
    const rows = await this.db
      .select()
      .from(skillCards)
      .where(where)
      .orderBy(desc(skillCards.createdAt), desc(skillCards.id))
      .limit(pageSize)
      .offset(cursor ? 0 : (page - 1) * pageSize);

    // 点赞/点踩计数（一次 group by，不逐卡查）：与 trials 分开展示
    const feedbackByCard: Map<string, FeedbackCounts> =
      await this.loadFeedbackCounts(rows.map((r: SkillCardRow) => r.id));
    const items = rows.map(
      (r: SkillCardRow): SkillCardView =>
        toView(r, feedbackByCard.get(r.id) ?? EMPTY_FEEDBACK),
    );
    return { items, total, page, pageSize };
  }

  /** 批量统计技能卡的点赞/点踩次数（thumbs_up / thumbs_down 事件） */
  private async loadFeedbackCounts(
    skillIds: string[],
  ): Promise<Map<string, FeedbackCounts>> {
    const counts = new Map<string, FeedbackCounts>();
    if (skillIds.length === 0) return counts;
    const rows = await this.db
      .select({
        skillId: skillEvents.skillId,
        eventType: skillEvents.eventType,
        total: count(),
      })
      .from(skillEvents)
      .where(
        and(
          inArray(skillEvents.skillId, skillIds),
          inArray(skillEvents.eventType, ['thumbs_up', 'thumbs_down']),
        ),
      )
      .groupBy(skillEvents.skillId, skillEvents.eventType);
    for (const row of rows) {
      const current: FeedbackCounts = counts.get(row.skillId) ?? {
        up: 0,
        down: 0,
      };
      if (row.eventType === 'thumbs_up') current.up += Number(row.total);
      else current.down += Number(row.total);
      counts.set(row.skillId, current);
    }
    return counts;
  }

  /** 单卡点查（只读，bank 隔离，不存在 404） */
  async getById(bankId: string, skillId: string): Promise<SkillCardView> {
    const rows = await this.db
      .select()
      .from(skillCards)
      .where(and(eq(skillCards.id, skillId), eq(skillCards.bankId, bankId)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException('技能卡不存在');
    const feedback: Map<string, FeedbackCounts> =
      await this.loadFeedbackCounts([row.id]);
    return toView(row, feedback.get(row.id) ?? EMPTY_FEEDBACK);
  }

  /** 技能卡事件时间线（只读，按 skill 归属 bank 校验隔离） */
  async listEvents(
    bankId: string,
    skillId: string,
    page: number,
    pageSize: number,
  ): Promise<PageResult<SkillEventItem>> {
    const skillRows = await this.db
      .select({ id: skillCards.id })
      .from(skillCards)
      .where(and(eq(skillCards.id, skillId), eq(skillCards.bankId, bankId)))
      .limit(1);
    if (skillRows.length === 0) {
      throw new NotFoundException('技能卡不存在');
    }

    const [{ total }] = await this.db
      .select({ total: count() })
      .from(skillEvents)
      .where(eq(skillEvents.skillId, skillId));
    const rows = await this.db
      .select()
      .from(skillEvents)
      .where(eq(skillEvents.skillId, skillId))
      .orderBy(desc(skillEvents.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items: SkillEventItem[] = rows.map(
      (r: typeof skillEvents.$inferSelect) => serializeSkillEvent(r),
    );
    this.logger.debug(`技能卡事件查询 skillId=${skillId} total=${total}`);
    return { items, total, page, pageSize };
  }

  /** 阶段 0 度量回显：各状态计数（控制台页头部统计） */
  async statusCounts(bankId: string): Promise<Record<SkillCardStatus, number>> {
    const rows = await this.db
      .select({
        status: skillCards.status,
        total: count(),
      })
      .from(skillCards)
      .where(eq(skillCards.bankId, bankId))
      .groupBy(skillCards.status);
    const out: Record<SkillCardStatus, number> = {
      candidate: 0,
      active: 0,
      archived: 0,
    };
    for (const row of rows) {
      if (isSkillCardStatus(row.status)) out[row.status] = row.total;
    }
    return out;
  }

  /**
   * v1.48.0 版本还原：把 contentHistory 中指定版本的内容回写为当前版本。
   * 当前内容先存前像（reason=restore），version+1，η/试验/状态/来源/lastUsedAt 不动
   *（对齐 v1.28.2 教训：还原不是复用，不刷活跃时间戳）；写 restored 事件。
   * 乐观锁：UPDATE 带读取时 version 守卫，0 行报冲突让调用方重试。
   */
  async restoreVersion(
    bankId: string,
    skillId: string,
    version: number,
  ): Promise<SkillCardRestoreResult> {
    return this.db.transaction(async (tx): Promise<SkillCardRestoreResult> => {
      const rows = await tx
        .select()
        .from(skillCards)
        .where(and(eq(skillCards.id, skillId), eq(skillCards.bankId, bankId)))
        .limit(1)
        .for('update');
      const row = rows[0];
      if (!row) throw new NotFoundException('技能卡不存在');
      const history = coerceSkillCardHistory(row.contentHistory);
      const target = history.find(
        (entry: SkillCardHistoryEntry): boolean => entry.version === version,
      );
      if (!target) {
        throw new BadRequestException(
          `历史版本 v${version} 不存在（仅保留最近 20 个版本）`,
        );
      }
      const nextHistory = appendSkillCardHistory(
        row.contentHistory,
        captureSkillCardSnapshot(row, 'restore'),
      );
      const updated = await tx
        .update(skillCards)
        .set({
          invocationGuide: target.invocationGuide,
          procedureJson: target.procedure,
          parametersJson: target.parameters,
          examplesJson: target.examples,
          decisionGuidanceJson: target.decisionGuidance,
          contentHistory: nextHistory,
          version: sql`${skillCards.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(eq(skillCards.id, skillId), eq(skillCards.version, row.version)),
        )
        .returning({ id: skillCards.id, version: skillCards.version });
      if (updated.length === 0) {
        throw new BadRequestException('技能卡已被并发修改，请刷新后重试');
      }
      await tx.insert(skillEvents).values({
        bankId,
        skillId,
        eventType: 'restored',
        payloadJson: {
          version: updated[0].version,
          restoredFrom: version,
        } as Record<string, unknown>,
      });
      this.logger.log(
        `技能卡版本还原 skillId=${skillId} v${version} → v${updated[0].version}`,
      );
      return {
        skillId,
        version: updated[0].version,
        restoredFrom: version,
      };
    });
  }
}

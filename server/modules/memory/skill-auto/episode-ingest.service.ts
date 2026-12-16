/**
 * episode 受理（L1 阶段 3 数据流入口）：
 * 清洗 → 准入门 → 幂等（taskId 唯一键 / 指纹同日兜底）→ 信号计算 → 落库 → 旁路触发。
 *
 * 设计约定：
 * - 拒收行同样落库（outcome_reason 记原因、processed_at 置 now），可审计且不再被扫描；
 * - 幂等命中返回既有 episodeId + status=duplicate，INSERT 撞 23505 时回读同样返回 duplicate；
 * - 伪造/未来日期不在此校验，但非法日历日期（如 2026-02-30）按 skill-lifecycle 同款往返校验拒收。
 */
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { and, eq, gte, lt } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { taskEpisodes } from '@server/database/schema';
import { isPgUniqueViolation } from '@server/common/utils/pg-errors';
import type {
  EpisodeIngestResult,
  EpisodeOutcome,
  EpisodeReward,
  OpenApiEpisodeIngestReq,
  TaskEpisodeStep,
} from '@shared/api.interface';
import { sanitizeUtf8 } from '../text-sanitize';
import { episodeFingerprint } from './skill-draft.util';
import { backpropValues, episodeRewardOf } from './skill-signal.math';
import { SkillAutogenTriggerService } from './skill-autogen-trigger.service';

/** 单条 episode 步数上限（超出截断，DTO 已限字段长度） */
const MAX_STEPS = 50;
/** goal 字符上限（与 OpenApiEpisodeDto MaxLength(8000) 对齐） */
const GOAL_MAX = 8000;
/** 步骤字段字符上限（与 DTO MaxLength(4000) 对齐，服务端二次兜底） */
const STEP_FIELD_MAX = 4000;
const TOOL_FIELD_MAX = 255;
/** V 均值保留位（只做展示口径，不参与判定） */
const MEAN_DECIMALS = 4;

/** 准入门拒收原因（落 outcome_reason，调用方按字符串展示） */
type EpisodeRejectReason = 'no_goal' | 'too_few_steps' | 'no_signal';

interface EpisodeSignal {
  rHuman: number;
  vMean: number;
  rewardJson: Record<string, unknown>;
}

/** 单字段清洗：剔孤立代理项 + 截断上限 */
function cleanField(value: string | undefined, max: number): string {
  if (value === undefined) return '';
  return sanitizeUtf8(value).slice(0, max);
}

/** 步骤清洗：丢空 action，保留唯一/可选字段，最多 MAX_STEPS 步 */
function cleanSteps(raw: readonly TaskEpisodeStep[]): TaskEpisodeStep[] {
  const steps: TaskEpisodeStep[] = [];
  for (const item of raw.slice(0, MAX_STEPS)) {
    const action = cleanField(item.action, STEP_FIELD_MAX).trim();
    if (action.length === 0) continue;
    const step: TaskEpisodeStep = {
      obs: cleanField(item.obs, STEP_FIELD_MAX),
      action,
    };
    const tool = cleanField(item.tool, TOOL_FIELD_MAX).trim();
    if (tool.length > 0) step.tool = tool;
    if (item.ok !== undefined) step.ok = item.ok;
    if (item.detail !== undefined) {
      step.detail = cleanField(item.detail, STEP_FIELD_MAX);
    }
    steps.push(step);
  }
  return steps;
}

/** 准入门：goal 空 / 步数不足 / 无工具且无结论信号 → 拒收 */
function rejectReasonOf(
  goal: string,
  steps: readonly TaskEpisodeStep[],
  outcome: EpisodeOutcome,
): EpisodeRejectReason | null {
  if (goal.length === 0) return 'no_goal';
  if (steps.length < 2) return 'too_few_steps';
  const hasTool = steps.some(
    (s: TaskEpisodeStep): boolean =>
      typeof s.tool === 'string' && s.tool.length > 0,
  );
  if (!hasTool && outcome === 'unknown') return 'no_signal';
  return null;
}

/**
 * occurredAt 解析：非法日历日期（2026-02-30 这类会被 Date 滚动成 3 月）按 400 拒收，
 * 与 skill-lifecycle trial 的往返校验同款；缺省取服务端当前时间。
 */
function parseOccurredAt(raw: string | undefined): Date {
  if (raw === undefined) return new Date();
  const parsed = new Date(raw);
  const dayPart = /^(\d{4})-(\d{2})-(\d{2})/u.exec(raw);
  let invalidCalendar = false;
  if (dayPart !== null) {
    const y = Number(dayPart[1]);
    const m = Number(dayPart[2]);
    const d = Number(dayPart[3]);
    const probe = new Date(Date.UTC(y, m - 1, d));
    invalidCalendar =
      probe.getUTCFullYear() !== y ||
      probe.getUTCMonth() !== m - 1 ||
      probe.getUTCDate() !== d;
  }
  if (!Number.isFinite(parsed.getTime()) || invalidCalendar) {
    throw new BadRequestException(`occurredAt 不是合法日期: ${raw}`);
  }
  return parsed;
}

/** occurredAt 所在 UTC 自然日区间（指纹兜底幂等的同日判定） */
function utcDayBounds(at: Date): { start: Date; end: Date } {
  const startMs = Date.UTC(
    at.getUTCFullYear(),
    at.getUTCMonth(),
    at.getUTCDate(),
  );
  return { start: new Date(startMs), end: new Date(startMs + 86400000) };
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** 信号计算：R_human（三轴/outcome 锚）+ 每步反射回溯 V 的均值 */
function computeSignal(
  reward: EpisodeReward | undefined,
  outcome: EpisodeOutcome,
  steps: readonly TaskEpisodeStep[],
): EpisodeSignal {
  const rHuman = episodeRewardOf(reward, outcome);
  const values = backpropValues([...steps], rHuman);
  const sum = values.reduce((acc: number, v: number) => acc + v, 0);
  const vMean = values.length === 0 ? 0 : sum / values.length;
  return {
    rHuman,
    vMean: roundTo(vMean, MEAN_DECIMALS),
    rewardJson: { ...(reward ?? {}), rHuman, vMean: roundTo(vMean, MEAN_DECIMALS) },
  };
}

@Injectable()
export class EpisodeIngestService {
  private readonly logger = new Logger(EpisodeIngestService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly skillAutogenTrigger: SkillAutogenTriggerService,
  ) {}

  async ingest(
    bankId: string,
    agentId: string,
    dto: OpenApiEpisodeIngestReq,
  ): Promise<EpisodeIngestResult> {
    const goal = cleanField(dto.goal, GOAL_MAX).trim();
    const steps = cleanSteps(Array.isArray(dto.steps) ? dto.steps : []);
    const occurredAt = parseOccurredAt(dto.occurredAt);
    const fingerprint = episodeFingerprint(bankId, goal, steps);
    const signal = computeSignal(dto.reward, dto.outcome, steps);

    // 幂等 ①：同 bank + taskId 命中既有行（含已拒收行）直接返回
    const duplicateId = await this.findExisting(
      bankId,
      dto.taskId,
      fingerprint,
      occurredAt,
    );
    if (duplicateId !== null) {
      this.logger.log(
        `episode 幂等命中 bankId=${bankId} taskId=${dto.taskId ?? 'null'} episodeId=${duplicateId}`,
      );
      return { episodeId: duplicateId, status: 'duplicate' };
    }

    const reason = rejectReasonOf(goal, steps, dto.outcome);
    const rejected = reason !== null;
    const written = await this.insertEpisode({
      bankId,
      agentId,
      dto,
      goal,
      steps,
      occurredAt,
      fingerprint,
      signal,
      reason,
    });

    if (written.duplicate) {
      this.logger.log(
        `episode 并发撞唯一索引回读为幂等 bankId=${bankId} episodeId=${written.id}`,
      );
      return { episodeId: written.id, status: 'duplicate' };
    }

    if (rejected) {
      this.logger.log(
        `episode 拒收 bankId=${bankId} reason=${reason ?? ''} episodeId=${written.id}`,
      );
      return { episodeId: written.id, status: 'rejected', reason: reason ?? '' };
    }

    this.logger.log(
      `episode 受理 bankId=${bankId} episodeId=${written.id} ` +
        `steps=${steps.length} outcome=${dto.outcome} rHuman=${signal.rHuman}`,
    );
    this.triggerAutogenSafely(bankId);
    return { episodeId: written.id, status: 'accepted' };
  }

  /** 幂等查询：优先 taskId 唯一键，缺省按同库 + 同指纹 + 同日兜底 */
  private async findExisting(
    bankId: string,
    taskId: string | undefined,
    fingerprint: string,
    occurredAt: Date,
  ): Promise<string | null> {
    if (taskId !== undefined) {
      const rows = await this.db
        .select({ id: taskEpisodes.id })
        .from(taskEpisodes)
        .where(
          and(
            eq(taskEpisodes.bankId, bankId),
            eq(taskEpisodes.taskId, taskId),
          ),
        )
        .limit(1);
      return rows.length > 0 ? rows[0].id : null;
    }
    const bounds = utcDayBounds(occurredAt);
    const rows = await this.db
      .select({ id: taskEpisodes.id })
      .from(taskEpisodes)
      .where(
        and(
          eq(taskEpisodes.bankId, bankId),
          eq(taskEpisodes.fingerprint, fingerprint),
          gte(taskEpisodes.occurredAt, bounds.start),
          lt(taskEpisodes.occurredAt, bounds.end),
        ),
      )
      .limit(1);
    return rows.length > 0 ? rows[0].id : null;
  }

  /**
   * 落库：拒收行 processedAt=now（不再被扫描）+ outcomeReason=原因；
   * 受理行 processedAt=NULL 等待自动生成扫描。唯一索引并发由 23505 兜底回读。
   */
  private async insertEpisode(params: {
    bankId: string;
    agentId: string;
    dto: OpenApiEpisodeIngestReq;
    goal: string;
    steps: TaskEpisodeStep[];
    occurredAt: Date;
    fingerprint: string;
    signal: EpisodeSignal;
    reason: EpisodeRejectReason | null;
  }): Promise<{ id: string; duplicate: boolean }> {
    const { bankId, agentId, dto, signal, reason } = params;
    try {
      const rows = await this.db
        .insert(taskEpisodes)
        .values({
          bankId,
          agent: agentId,
          taskId: dto.taskId ?? null,
          goal: params.goal,
          outcome: dto.outcome,
          stepsJson: params.steps,
          rewardJson: signal.rewardJson,
          source: 'openapi',
          outcomeReason: reason,
          processedAt: reason === null ? null : new Date(),
          occurredAt: params.occurredAt,
          fingerprint: params.fingerprint,
        })
        .returning({ id: taskEpisodes.id });
      return { id: rows[0].id, duplicate: false };
    } catch (error) {
      if (!isPgUniqueViolation(error)) throw error;
      // 并发同 taskId/同指纹插入：回读既有行按 duplicate 返回
      const existingId = await this.findExisting(
        bankId,
        dto.taskId,
        params.fingerprint,
        params.occurredAt,
      );
      if (existingId !== null) return { id: existingId, duplicate: true };
      throw error;
    }
  }

  /** 旁路触发自动生成：触发器内部吞错，这里再兜一层，绝不影响受理结果 */
  private triggerAutogenSafely(bankId: string): void {
    try {
      this.skillAutogenTrigger.maybeRun(bankId);
    } catch (error) {
      this.logger.warn(
        `episode 受理后触发自动生成失败（不影响受理）bankId=${bankId}: ` +
          (error instanceof Error ? error.stack : String(error)),
      );
    }
  }
}

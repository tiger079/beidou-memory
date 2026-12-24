/**
 * v1.49.0 失败驱动 repair（设计稿 §2 阶段 8）：
 * trial 失败 / 点踩累计达阈值 → 事务外 LLM 归因与改写 → 安全门 → editBudget 裁剪
 * → 事务内乐观锁 + 前像 + repaired 事件。
 * 铁律：禁止在 FOR UPDATE 事务内等 LLM；修复不改名、不动 η / 试验计数 / status / lastUsedAt。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import type {
  SkillCardDecisionGuidance,
  SkillCardDraft,
  SkillVerificationItem,
} from '@shared/api.interface';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { skillCards, skillEvents, usageMetrics } from '@server/database/schema';
import { AiService } from '../ai.service';
import { sanitizeUtf8 } from '../text-sanitize';
import { coerceParameters } from '../skill-card.util';
import {
  appendSkillCardHistory,
  captureSkillCardSnapshot,
} from '../skill-card-history';
import { normalizeDraft } from './skill-draft.util';
import {
  clipEdits,
  countEdits,
  editBudgetOf,
  parseAttribution,
  safetyGate,
  type RepairAttribution,
} from './skill-repair-guard';
import {
  getSkillAutogenParams,
  type SkillAutogenParams,
} from './skill-autogen.config';

/** 事件扫描窗口（skill_events 按 _created_at 倒序） */
const EVENT_SCAN_LIMIT = 50;
/** 拒绝缓冲读入条数 */
const REJECTED_BUFFER_LIMIT = 3;
/** 单条试验备注 / 拒绝理由的入参长度上限 */
const NOTE_TEXT_LIMIT = 300;

/** repair 预读 / 加锁共用的卡内容投影 */
const cardColumns = {
  id: skillCards.id,
  version: skillCards.version,
  name: skillCards.name,
  status: skillCards.status,
  invocationGuide: skillCards.invocationGuide,
  triggerJson: skillCards.triggerJson,
  procedureJson: skillCards.procedureJson,
  parametersJson: skillCards.parametersJson,
  examplesJson: skillCards.examplesJson,
  decisionGuidanceJson: skillCards.decisionGuidanceJson,
  preconditionsJson: skillCards.preconditionsJson,
  verificationJson: skillCards.verificationJson,
  invalidatorsJson: skillCards.invalidatorsJson,
  contentHistory: skillCards.contentHistory,
  provenanceJson: skillCards.provenanceJson,
};

interface RepairCardRow {
  id: string;
  version: number;
  name: string;
  status: string;
  invocationGuide: string | null;
  triggerJson: unknown;
  procedureJson: unknown;
  parametersJson: unknown;
  examplesJson: unknown;
  decisionGuidanceJson: unknown;
  preconditionsJson: unknown;
  verificationJson: unknown;
  invalidatorsJson: unknown;
  contentHistory: unknown;
  provenanceJson: unknown;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item: unknown): item is string => typeof item === 'string')
    .map((item: string) => sanitizeUtf8(item).trim())
    .filter((item: string) => item.length > 0);
}

function readSteps(value: unknown): SkillCardDraft['steps'] {
  if (!Array.isArray(value)) return [];
  const steps: SkillCardDraft['steps'] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.step !== 'string') continue;
    const step = sanitizeUtf8(rec.step);
    if (step.trim().length === 0) continue;
    steps.push({
      step,
      detail:
        typeof rec.detail === 'string' ? sanitizeUtf8(rec.detail) : undefined,
      tool: typeof rec.tool === 'string' ? sanitizeUtf8(rec.tool) : undefined,
      onFail:
        typeof rec.onFail === 'string' ? sanitizeUtf8(rec.onFail) : undefined,
    });
  }
  return steps;
}

function readExamples(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      out.push(sanitizeUtf8(item));
      continue;
    }
    if (item !== null && typeof item === 'object') {
      try {
        out.push(sanitizeUtf8(JSON.stringify(item) ?? ''));
      } catch {
        // 不可序列化的示例直接忽略
      }
    }
  }
  return out;
}

function readGuidance(value: unknown): {
  preference: string[];
  antiPattern: string[];
} {
  const rec = asRecord(value);
  return {
    preference: readStringArray(rec.preference),
    antiPattern: readStringArray(rec.antiPattern),
  };
}

function readVerification(value: unknown): SkillVerificationItem[] {
  if (!Array.isArray(value)) return [];
  const items: SkillVerificationItem[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const type = typeof rec.type === 'string' ? sanitizeUtf8(rec.type).trim() : '';
    if (type.length === 0) continue;
    items.push({
      type,
      content:
        typeof rec.content === 'string' ? sanitizeUtf8(rec.content) : undefined,
    });
  }
  return items;
}

/** 库行 → 修复输入草稿（旧列 procedure/parameters/examples/decisionGuidance 兼容映射） */
function rowToDraft(row: RepairCardRow): SkillCardDraft {
  const guidance = readGuidance(row.decisionGuidanceJson);
  return {
    name: row.name,
    trigger: readStringArray(row.triggerJson),
    steps: readSteps(row.procedureJson),
    parameters: coerceParameters(row.parametersJson),
    examples: readExamples(row.examplesJson),
    preconditions: readStringArray(row.preconditionsJson),
    preference: guidance.preference,
    antiPattern: guidance.antiPattern,
    verification: readVerification(row.verificationJson),
    invalidators: readStringArray(row.invalidatorsJson),
  };
}

function toGuidance(draft: SkillCardDraft): SkillCardDecisionGuidance | null {
  if (draft.preference.length === 0 && draft.antiPattern.length === 0) {
    return null;
  }
  return {
    preference: [...draft.preference],
    antiPattern: [...draft.antiPattern],
  };
}

/** repair 新增建议列表：字符串数组守卫 + 清洗 + 去重 + 封顶 */
function coerceTextList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const text = sanitizeUtf8(item).trim();
    if (text.length === 0 || out.includes(text)) continue;
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

function mergeUnique(base: string[], extra: string[]): string[] {
  const out: string[] = [...base];
  for (const item of extra) {
    const text = item.trim();
    if (text.length === 0 || out.includes(text)) continue;
    out.push(text);
  }
  return out;
}

function mergeSteps(
  base: SkillCardDraft['steps'],
  extra: SkillCardDraft['steps'],
): SkillCardDraft['steps'] {
  const out: SkillCardDraft['steps'] = [...base];
  for (const step of extra) {
    if (out.some((s: { step: string }) => s.step === step.step)) continue;
    out.push(step);
    if (out.length >= 10) break;
  }
  return out;
}

function mergeParameters(
  base: SkillCardDraft['parameters'],
  extra: SkillCardDraft['parameters'],
): SkillCardDraft['parameters'] {
  const out: SkillCardDraft['parameters'] = [...base];
  for (const param of extra) {
    if (out.some((p: { name: string }) => p.name === param.name)) continue;
    out.push(param);
  }
  return out;
}

function mergeVerification(
  base: SkillVerificationItem[],
  extra: SkillVerificationItem[],
): SkillVerificationItem[] {
  const out: SkillVerificationItem[] = [...base];
  for (const item of extra) {
    if (out.some((v: SkillVerificationItem) => v.type === item.type && v.content === item.content)) {
      continue;
    }
    out.push(item);
  }
  return out;
}

function coerceCardStatus(raw: string): 'candidate' | 'active' | 'archived' {
  return raw === 'active' || raw === 'archived' ? raw : 'candidate';
}

/** 上海时区（UTC+8，无夏令时）自然日 0 点 */
function shanghaiDayStart(now: Date = new Date()): Date {
  const offsetMs = 8 * 3600 * 1000;
  const localMs = now.getTime() + offsetMs;
  const dayStartLocalMs = Math.floor(localMs / 86400000) * 86400000;
  return new Date(dayStartLocalMs - offsetMs);
}

function noteOf(payload: Record<string, unknown>): string {
  return typeof payload.note === 'string'
    ? sanitizeUtf8(payload.note).slice(0, NOTE_TEXT_LIMIT)
    : '';
}

function summarizeRejection(payload: Record<string, unknown>): string {
  const attribution = asRecord(payload.attribution);
  const parts: string[] = [];
  const type = typeof attribution.type === 'string' ? attribution.type : '';
  const action = typeof attribution.action === 'string' ? attribution.action : '';
  if (type.length > 0) parts.push(`type=${type}`);
  if (action.length > 0) parts.push(`action=${action}`);
  if (typeof attribution.reason === 'string' && attribution.reason.length > 0) {
    parts.push(`reason=${attribution.reason}`);
  }
  if (typeof payload.gateReason === 'string' && payload.gateReason.length > 0) {
    parts.push(`gate=${payload.gateReason}`);
  }
  return parts.join('；').slice(0, NOTE_TEXT_LIMIT);
}

/** 修复输入文本：当前卡 + 失败/成功试验备注 + 编辑预算 + 拒绝缓冲 */
function buildRepairInput(args: {
  draft: SkillCardDraft;
  budget: number;
  failNotes: string[];
  successNotes: string[];
  rejected: string[];
}): string {
  const lines: string[] = [];
  lines.push('[CURRENT_SKILL_CARD]');
  lines.push(JSON.stringify(args.draft));
  lines.push('[FAILURE_TRIALS]');
  if (args.failNotes.length === 0) lines.push('- （无备注）');
  for (const note of args.failNotes) {
    lines.push(`- ${note.length > 0 ? note : '（无备注）'}`);
  }
  lines.push('[SUCCESS_TRIALS]');
  if (args.successNotes.length === 0) lines.push('- （无备注）');
  for (const note of args.successNotes) {
    lines.push(`- ${note.length > 0 ? note : '（无备注）'}`);
  }
  lines.push('[REJECTED_REPAIRS]');
  if (args.rejected.length === 0) lines.push('- （无）');
  for (const item of args.rejected) lines.push(`- ${item}`);
  lines.push(`[EDIT_BUDGET] ${args.budget}`);
  lines.push(
    '只输出 JSON：{"type","action","reason","addAntiPattern","addInvalidators"}；' +
      'type ∈ step_missing|step_wrong|guidance_misleading|param_stale|scope_wrong；' +
      'action ∈ expand|prune|reshape；addAntiPattern 给 1-3 条基于失败备注的具体改进提醒，' +
      'addInvalidators 给 0-2 条新增失效条件；不要重写整张技能卡，也不要输出 card 字段。',
  );
  return lines.join('\n');
}

@Injectable()
export class SkillRepairService {
  private readonly logger = new Logger(SkillRepairService.name);
  /** 在途去重：bankId:skillId → 过期时间戳 */
  private readonly inflight = new Map<string, number>();

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
  ) {}

  /**
   * 旁路入口（lifecycle 在 trial 失败 / 点踩事务提交后调用）：
   * mode=off/shadow 直接返回，同卡在途按 inflightTtlMs 去重，全程吞错只 warn。
   */
  async maybeRepair(bankId: string, skillId: string): Promise<void> {
    const params = getSkillAutogenParams();
    if (params.mode === 'off' || params.mode === 'shadow') return;

    const key = `${bankId}:${skillId}`;
    const now = Date.now();
    const inflightUntil = this.inflight.get(key);
    if (inflightUntil !== undefined && inflightUntil > now) return;
    const stamp = now + params.inflightTtlMs;
    this.inflight.set(key, stamp);

    try {
      await this.runRepair(bankId, skillId, params);
    } catch (error) {
      this.logger.warn(
        `技能卡修复失败（不阻断主链路）bankId=${bankId} skillId=${skillId}: ` +
          (error instanceof Error ? error.message : String(error)),
      );
    } finally {
      if (this.inflight.get(key) === stamp) this.inflight.delete(key);
    }
  }

  private async runRepair(
    bankId: string,
    skillId: string,
    params: SkillAutogenParams,
  ): Promise<void> {
    // 1. 事务外预读（LLM 与后续加锁共用基准版本）
    const rows: RepairCardRow[] = await this.db
      .select(cardColumns)
      .from(skillCards)
      .where(and(eq(skillCards.id, skillId), eq(skillCards.bankId, bankId)))
      .limit(1);
    const row = rows[0];
    if (row === undefined) return;
    const status = coerceCardStatus(row.status);
    if (status === 'archived') return; // 归档卡不修
    const budget = editBudgetOf(status, params);
    if (budget <= 0) return;

    // 2. 失败信号：最近一次 repaired 之后的 fail trial + 点踩合计
    const signalEvents = await this.db
      .select({
        eventType: skillEvents.eventType,
        payloadJson: skillEvents.payloadJson,
      })
      .from(skillEvents)
      .where(
        and(
          eq(skillEvents.bankId, bankId),
          eq(skillEvents.skillId, skillId),
          inArray(skillEvents.eventType, ['trial', 'repaired', 'thumbs_down']),
        ),
      )
      .orderBy(desc(skillEvents.createdAt))
      .limit(EVENT_SCAN_LIMIT);

    let failures = 0;
    const failNotes: string[] = [];
    const successNotes: string[] = [];
    for (const event of signalEvents) {
      if (event.eventType === 'repaired') break;
      if (event.eventType === 'thumbs_down') {
        failures += 1;
        continue;
      }
      if (event.eventType !== 'trial') continue;
      const payload = asRecord(event.payloadJson);
      const note = noteOf(payload);
      if (payload.outcome === 'fail') {
        failures += 1;
        if (failNotes.length < 5) failNotes.push(note);
        continue;
      }
      if (payload.outcome === 'pass' && successNotes.length < 5) {
        successNotes.push(note);
      }
    }
    if (failures < params.repairFailThreshold) return;

    // 3. 日预算（M4 计量行 phase=skill_repair，按库 + 未归属行计）
    const usedToday = await this.dailyRepairCount(bankId);
    if (usedToday >= params.dailyRepair) {
      this.logger.debug(
        `技能卡修复日预算已用尽 bankId=${bankId} used=${usedToday} ` +
          `limit=${params.dailyRepair}`,
      );
      return;
    }

    // 4. 拒绝缓冲：该卡最近被安全门拒掉的修复建议（repairRejected 事件）
    const rejectedRows = await this.db
      .select({ payloadJson: skillEvents.payloadJson })
      .from(skillEvents)
      .where(
        and(
          eq(skillEvents.bankId, bankId),
          eq(skillEvents.skillId, skillId),
          eq(skillEvents.eventType, 'note'),
          sql`${skillEvents.payloadJson}->>'repairRejected' = 'true'`,
        ),
      )
      .orderBy(desc(skillEvents.createdAt))
      .limit(REJECTED_BUFFER_LIMIT);
    const rejected: string[] = rejectedRows
      .map((item: { payloadJson: unknown }) =>
        summarizeRejection(asRecord(item.payloadJson)),
      )
      .filter((item: string) => item.length > 0);

    // 5. LLM 归因 + 改写（事务外，禁止持锁等 LLM）
    const draft = rowToDraft(row);
    const input = buildRepairInput({
      draft,
      budget,
      failNotes,
      successNotes,
      rejected,
    });
    const raw = await this.aiService.skillRepair(input);
    const attribution: RepairAttribution = parseAttribution(raw);
    // LLM 只做归因 + 反模式/失效条件建议（整卡重写易返空且违背「保留原卡意图」），
    // 字段级确定性应用到旧草稿上；历史整卡输出仍兼容。
    const suggested = normalizeDraft(raw.card);
    const addAntiPattern = coerceTextList(raw.addAntiPattern, 3);
    const addInvalidators = coerceTextList(raw.addInvalidators, 2);
    const baseDraft: SkillCardDraft = suggested ?? draft;
    const nextDraft: SkillCardDraft = {
      ...draft,
      antiPattern: mergeUnique(draft.antiPattern, [
        ...(suggested?.antiPattern ?? []),
        ...addAntiPattern,
      ]).slice(0, 20),
      invalidators: mergeUnique(draft.invalidators, [
        ...(suggested?.invalidators ?? []),
        ...addInvalidators,
      ]).slice(0, 20),
    };
    if (suggested !== null) {
      nextDraft.steps = mergeSteps(draft.steps, suggested.steps);
      nextDraft.parameters = mergeParameters(draft.parameters, suggested.parameters);
      nextDraft.trigger = mergeUnique(draft.trigger, suggested.trigger).slice(0, 5);
      nextDraft.preconditions = mergeUnique(draft.preconditions, suggested.preconditions);
      nextDraft.examples = mergeUnique(draft.examples, suggested.examples);
      nextDraft.preference = mergeUnique(draft.preference, suggested.preference);
      nextDraft.verification = mergeVerification(draft.verification, suggested.verification);
    }
    if (nextDraft.antiPattern.length === 0 && draft.antiPattern.length === 0) {
      this.logger.warn(`技能卡修复未产出反模式，跳过 skillId=${skillId}`);
      return;
    }
    void baseDraft;

    // 7. 安全门：不过则落 note 拒绝缓冲
    const gate = safetyGate(draft, nextDraft);
    if (!gate.passed) {
      await this.db.insert(skillEvents).values({
        bankId,
        skillId,
        eventType: 'note',
        payloadJson: {
          repairRejected: true,
          attribution,
          reason: attribution.reason,
          gateReason: gate.reason ?? null,
          baseVersion: row.version,
        } as Record<string, unknown>,
      });
      this.logger.warn(
        `技能卡修复未过安全门 skillId=${skillId}: ${gate.reason ?? ''}`,
      );
      return;
    }

    // 8. editBudget 裁剪
    const edits = countEdits(draft, nextDraft);
    const finalDraft =
      edits > budget ? clipEdits(draft, nextDraft, budget) : nextDraft;

    // 9. 两段式写回：加锁 → 乐观版本校验 → 前像 → 内容更新 + repaired 事件
    await this.db.transaction(async (tx) => {
      const lockedRows: RepairCardRow[] = await tx
        .select(cardColumns)
        .from(skillCards)
        .where(and(eq(skillCards.id, skillId), eq(skillCards.bankId, bankId)))
        .limit(1)
        .for('update');
      const locked = lockedRows[0];
      if (locked === undefined) {
        this.logger.warn(`技能卡修复加锁未命中 skillId=${skillId}`);
        return;
      }
      if (locked.version !== row.version) {
        this.logger.warn(
          `技能卡修复已过期（LLM 窗口内版本变化）skillId=${skillId} ` +
            `base=${row.version} current=${locked.version}`,
        );
        return;
      }

      const nextHistory = appendSkillCardHistory(
        locked.contentHistory,
        captureSkillCardSnapshot(locked, 'repair'),
      );
      const provenance = asRecord(locked.provenanceJson);
      const repairCount =
        typeof provenance.repairCount === 'number'
          ? provenance.repairCount
          : 0;

      const updatedRows = await tx
        .update(skillCards)
        .set({
          procedureJson: finalDraft.steps,
          parametersJson: finalDraft.parameters,
          examplesJson: finalDraft.examples,
          decisionGuidanceJson: toGuidance(finalDraft),
          triggerJson: finalDraft.trigger,
          preconditionsJson: finalDraft.preconditions,
          verificationJson: finalDraft.verification,
          invalidatorsJson: finalDraft.invalidators,
          contentHistory: nextHistory,
          origin: 'repair',
          provenanceJson: {
            ...provenance,
            repairCount: repairCount + 1,
          } as Record<string, unknown>,
          version: sql`${skillCards.version} + 1`,
          // 修复不是复用：η / 试验计数 / status / lastUsedAt 一律不动
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(skillCards.id, skillId),
            eq(skillCards.bankId, bankId),
            eq(skillCards.version, locked.version),
          ),
        )
        .returning({ id: skillCards.id, version: skillCards.version });
      if (updatedRows.length === 0) {
        this.logger.warn(`技能卡修复写回未命中（并发已改）skillId=${skillId}`);
        return;
      }

      await tx.insert(skillEvents).values({
        bankId,
        skillId,
        eventType: 'repaired',
        payloadJson: {
          attribution,
          edits,
          baseVersion: locked.version,
          newVersion: updatedRows[0].version,
        } as Record<string, unknown>,
      });
      this.logger.log(
        `技能卡修复完成 skillId=${skillId} type=${attribution.type} ` +
          `action=${attribution.action} edits=${edits}/${budget} ` +
          `version ${locked.version}→${updatedRows[0].version}`,
      );
    });
  }

  /** 当日修复用量（M4 行当前多未归属库，按「本库 + 未归属」合计避免预算失效） */
  private async dailyRepairCount(bankId: string): Promise<number> {
    const rows = await this.db
      .select({
        total: sql<number>`coalesce(sum(${usageMetrics.callCount}), 0)`,
      })
      .from(usageMetrics)
      .where(
        and(
          eq(usageMetrics.phase, 'skill_repair'),
          gte(usageMetrics.createdAt, shanghaiDayStart()),
          or(eq(usageMetrics.bankId, bankId), isNull(usageMetrics.bankId)),
        ),
      );
    return Number(rows[0]?.total ?? 0);
  }
}

import { createHash } from 'node:crypto';

import { BadRequestException, type Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  isSpeaker,
  type RetainMessage,
  type RetainReq,
  type RetainSkillCardReq,
  type SkillVerificationItem,
  type Speaker,
} from '@shared/api.interface';
import {
  composeMessageText,
  composeSingleSpeakerText,
  validateSpeakerInput,
  type ComposedSpeakerText,
} from '@shared/speaker-text';
import { banks, retainAudit } from '@server/database/schema';
import { isPgUniqueViolation } from '@server/common/utils/pg-errors';
import { scanSensitive } from '../sensitive-scan';
import { sanitizeUtf8 } from '../text-sanitize';

/** 进行中幂等窗口：超过该时长的 processing 行视为中断，由新请求接替 */
export const PROCESSING_TTL_MS = 10 * 60 * 1000;
/** 在途状态：排队待排空 + 后台提取中 */
export const INFLIGHT_STATUSES: string[] = ['processing', 'extracting'];
/** 异步受理审计行 detail 的 JSON 信封前缀 */
export const ASYNC_ENVELOPE_PREFIX = '{"mode":"async"';

/**
 * 自动建卡附加元信息（v1.49.0）：只影响 skill_cards 新增列与事件留痕，
 * 不改既有写入语义；缺省时 autoColumnsOf 整块不出现（旧调用零变化）。
 */
export interface SkillAutoMeta {
  origin: 'auto' | 'repair';
  provenance: Record<string, unknown>;
  draft?: {
    trigger: string[];
    preconditions: string[];
    verification: SkillVerificationItem[];
    invalidators: string[];
    evidence: Record<string, unknown>;
  };
}

/** 提取流程执行入参（同步通道与后台排空共用） */
export interface RetainExecuteParams {
  bankId: string;
  source: string;
  /** 敏感扫描后的干净文本 */
  content: string;
  taskId?: string;
  occurredAt?: string;
  skipIntegration?: boolean;
  /** L1 技能卡载荷：存在时跳过通用文本抽取，走结构化写入 */
  skillCard?: RetainSkillCardReq;
  /** v1.49.0 自动卡元信息：存在时写入 trigger/preconditions/verification 等新列 */
  autoMeta?: SkillAutoMeta;
  /** v1.94.0 单说话人兜底（messages 多角色时为 null，归属由原文标记区间决定） */
  speaker?: Speaker | null;
  /** v1.94.0 结构化轮次（后台排空据此还原区间；单说话人调用为 undefined） */
  messages?: RetainMessage[];
  /** v1.94.0 自由上下文 */
  context?: string | null;
  /** v1.94.0 标签（已去空、去重、限长） */
  tags?: string[];
}

/** 异步受理审计行 detail 中保存的载荷信封 */
export interface AsyncRetainEnvelope {
  mode: 'async';
  req: RetainExecuteParams;
}

export function parseAsyncEnvelope(
  detail: string | null,
): AsyncRetainEnvelope | null {
  if (detail === null || !detail.startsWith(ASYNC_ENVELOPE_PREFIX)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(detail);
    if (parsed === null || typeof parsed !== 'object') return null;
    const candidate = parsed as { mode?: unknown; req?: unknown };
    if (candidate.mode !== 'async') return null;
    if (candidate.req === null || typeof candidate.req !== 'object') {
      return null;
    }
    const req = candidate.req as Record<string, unknown>;
    if (typeof req.bankId !== 'string') return null;
    if (typeof req.source !== 'string') return null;
    if (typeof req.content !== 'string') return null;
    return {
      mode: 'async',
      req: {
        bankId: req.bankId,
        source: req.source,
        content: req.content,
        taskId: typeof req.taskId === 'string' ? req.taskId : undefined,
        occurredAt:
          typeof req.occurredAt === 'string' ? req.occurredAt : undefined,
        skipIntegration:
          typeof req.skipIntegration === 'boolean'
            ? req.skipIntegration
            : undefined,
        skillCard:
          req.skillCard !== null &&
          typeof req.skillCard === 'object' &&
          !Array.isArray(req.skillCard) &&
          typeof (req.skillCard as { name?: unknown }).name === 'string'
            ? (req.skillCard as RetainSkillCardReq)
            : undefined,
        speaker:
          typeof req.speaker === 'string' && isSpeaker(req.speaker)
            ? req.speaker
            : null,
        messages: Array.isArray(req.messages)
          ? (req.messages as RetainMessage[])
          : undefined,
        context: typeof req.context === 'string' ? req.context : null,
        tags: Array.isArray(req.tags)
          ? (req.tags as string[])
          : [],
      },
    };
  } catch {
    return null;
  }
}

/**
 * RETURNING 结果 id 归一：postgres.js 多语句场景可能返回嵌套数组，
 * 头部为数组时取末元素（最后一条语句的结果）后再逐行取 id
 */
export function extractReturnedIds(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  const head: unknown = rows.length > 0 ? rows[0] : undefined;
  const target: unknown = Array.isArray(head) ? rows[rows.length - 1] : rows;
  if (!Array.isArray(target)) return [];
  const ids: string[] = [];
  for (const row of target) {
    if (row === null || typeof row !== 'object') continue;
    const id: unknown = (row as { id?: unknown }).id;
    if (typeof id === 'string') ids.push(id);
  }
  return ids;
}

/** 两条受理通道各自的行为日志前缀（消息正文与改造前逐字一致） */
export interface RetainAcceptLogs {
  /** 历史成功行命中 */
  prior: string;
  /** 在途行命中 */
  inflight: string;
  /** 在途唯一索引竞态命中 */
  race: string;
  /** 受理成功（不传则不记，同步通道不记） */
  accepted?: string;
}

/** 受理结果：同一份幂等语义供同步 / 异步两条通道映射各自的响应结构 */
export type RetainAcceptOutcome =
  | { outcome: 'prior'; auditId: string }
  | { outcome: 'inflight'; auditId: string }
  | { outcome: 'accepted'; auditId: string; prepared: RetainExecuteParams };

/**
 * 唯一冲突回读：优先返回在途行，其次历史成功行；
 * 用于并发同内容请求抢同一在途唯一键时给出与既有幂等分支一致的响应
 */
export async function readDuplicateAudit(
  db: PostgresJsDatabase,
  bankId: string,
  hash: string,
): Promise<{ id: string; inflight: boolean } | null> {
  const inflightRows = await db
    .select({ id: retainAudit.id })
    .from(retainAudit)
    .where(
      and(
        eq(retainAudit.bankId, bankId),
        eq(retainAudit.hash, hash),
        inArray(retainAudit.status, INFLIGHT_STATUSES),
      ),
    )
    .orderBy(desc(retainAudit.createdAt))
    .limit(1);
  if (inflightRows.length > 0) {
    return { id: inflightRows[0].id, inflight: true };
  }
  const okRows = await db
    .select({ id: retainAudit.id })
    .from(retainAudit)
    .where(
      and(
        eq(retainAudit.bankId, bankId),
        eq(retainAudit.hash, hash),
        eq(retainAudit.status, 'ok'),
      ),
    )
    .limit(1);
  return okRows.length > 0 ? { id: okRows[0].id, inflight: false } : null;
}

/**
 * 受理原语（同步 retain 与异步 enqueueAsync 共用）：
 * 库校验 → 敏感扫描 → content_hash 历史成功幂等 → 在途幂等（含超窗重置）→
 * processing 审计行落库（撞在途唯一索引回读返回同构幂等结果）。
 * detail 由调用方给出（同步为受理中占位，异步为载荷信封），响应映射留在调用方。
 */
export async function acceptRetain(
  db: PostgresJsDatabase,
  logger: Logger,
  input: RetainReq,
  makeDetail: (prepared: RetainExecuteParams) => string,
  logs: RetainAcceptLogs,
): Promise<RetainAcceptOutcome> {
  const bankRows = await db
    .select({ id: banks.id })
    .from(banks)
    .where(eq(banks.id, input.bankId));
  if (bankRows.length === 0) {
    throw new BadRequestException('记忆库不存在');
  }
  const speakerError: string | null = validateSpeakerInput({
    speaker: input.speaker,
    messages: input.messages,
    content: input.content,
  });
  if (speakerError !== null) {
    throw new BadRequestException(speakerError);
  }
  const composed: ComposedSpeakerText = composeRetainText(input);
  const content = sanitizeUtf8(composed.text);
  const source = sanitizeUtf8(input.source);
  if (content.trim().length === 0) {
    throw new BadRequestException('记忆内容不能为空');
  }
  if (content.length > MAX_RETAIN_CONTENT_CHARS) {
    throw new BadRequestException(
      `记忆内容超过 ${MAX_RETAIN_CONTENT_CHARS} 字符上限`,
    );
  }

  const scan = scanSensitive(content);
  // hash 取拼装后的带标记文本：同一句话由不同说话人说出不算重复
  const hash = createHash('sha256').update(content).digest('hex');
  // 摘要必须取脱敏后文本，避免密码/token 明文落入审计页
  const rawDigest = scan.text.slice(0, 200);
  const prepared: RetainExecuteParams = {
    bankId: input.bankId,
    source,
    content: scan.text,
    taskId: input.taskId ? sanitizeUtf8(input.taskId) : undefined,
    occurredAt: input.occurredAt,
    skipIntegration: input.skipIntegration,
    skillCard: input.skillCard,
    speaker: defaultSpeakerOf(input),
    messages: input.messages,
    context: normalizeContext(input.context),
    tags: normalizeTags(input.tags),
  };

  const priorRows = await db
    .select({ id: retainAudit.id })
    .from(retainAudit)
    .where(
      and(
        eq(retainAudit.bankId, input.bankId),
        eq(retainAudit.hash, hash),
        eq(retainAudit.status, 'ok'),
      ),
    )
    .limit(1);
  if (priorRows.length > 0) {
    logger.log(`${logs.prior} bankId=${input.bankId}`);
    return { outcome: 'prior', auditId: priorRows[0].id };
  }

  const inflightRows = await db
    .select({ id: retainAudit.id, updatedAt: retainAudit.updatedAt })
    .from(retainAudit)
    .where(
      and(
        eq(retainAudit.bankId, input.bankId),
        eq(retainAudit.hash, hash),
        inArray(retainAudit.status, INFLIGHT_STATUSES),
      ),
    )
    .orderBy(desc(retainAudit.createdAt))
    .limit(1);
  if (inflightRows.length > 0) {
    // 判龄按 updatedAt（认领时刷新），与 reclaimStaleExtracting 同口径；
    // createdAt 是排队时间，积压行会被误判超窗致同内容双份提取
    const ageMs = Date.now() - new Date(inflightRows[0].updatedAt).getTime();
    if (ageMs < PROCESSING_TTL_MS) {
      logger.log(`${logs.inflight} bankId=${input.bankId}`);
      return { outcome: 'inflight', auditId: inflightRows[0].id };
    }
    const takenOver = await db
      .update(retainAudit)
      .set({
        status: 'failed',
        detail: '处理中断（超过10分钟未完成），由新请求接替',
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(retainAudit.id, inflightRows[0].id),
          inArray(retainAudit.status, INFLIGHT_STATUSES),
        ),
      )
      .returning({ id: retainAudit.id });
    if (takenOver.length === 0) {
      // 状态已流转（并发完成/被回收）：回读给幂等结果，不插新审计行
      const dup = await readDuplicateAudit(db, input.bankId, hash);
      if (dup !== null) {
        logger.log(`${logs.race} bankId=${input.bankId}`);
        return {
          outcome: dup.inflight ? 'inflight' : 'prior',
          auditId: dup.id,
        };
      }
    }
  }

  let auditId: string = '';
  try {
    const auditRows = await db
      .insert(retainAudit)
      .values({
        bankId: input.bankId,
        source,
        rawDigest,
        hash,
        status: 'processing',
        detail: makeDetail(prepared),
      })
      .returning({ id: retainAudit.id });
    auditId = auditRows[0].id;
  } catch (error) {
    if (!isPgUniqueViolation(error)) throw error;
    const dup = await readDuplicateAudit(db, input.bankId, hash);
    if (dup === null) throw error;
    logger.log(`${logs.race} bankId=${input.bankId}`);
    return { outcome: dup.inflight ? 'inflight' : 'prior', auditId: dup.id };
  }
  if (logs.accepted !== undefined) {
    logger.log(`${logs.accepted} auditId=${auditId}`);
  }
  return { outcome: 'accepted', auditId, prepared };
}

/** 写入正文上限（与 DTO 和拼装后二次校验同口径） */
export const MAX_RETAIN_CONTENT_CHARS = 60000;
/** 单次写入标签上限（超出截断，不报错） */
const MAX_RETAIN_TAGS = 20;

/** messages 优先拼标记原文；单说话人加一行标记；都没给则原文原样（向后兼容） */
function composeRetainText(input: RetainReq): ComposedSpeakerText {
  const messages = input.messages ?? [];
  if (messages.length > 0) return composeMessageText(messages);
  if (input.speaker !== undefined) {
    return composeSingleSpeakerText(input.speaker, input.content);
  }
  return { text: input.content, segments: [] };
}

/** 单说话人兜底：messages 全同角色时也算单一说话人，多角色则交给区间归属 */
function defaultSpeakerOf(input: RetainReq): Speaker | null {
  if (input.speaker !== undefined) return input.speaker;
  const messages = input.messages ?? [];
  if (messages.length === 0) return null;
  const roles = new Set(messages.map((m) => m.role));
  return roles.size === 1 ? messages[0].role : null;
}

function normalizeContext(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed: string = sanitizeUtf8(value).trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normalizeTags(value: string[] | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const raw of value) {
    const tag: string = sanitizeUtf8(String(raw)).trim();
    if (tag.length === 0 || tag.length > 64) continue;
    seen.add(tag);
    if (seen.size >= MAX_RETAIN_TAGS) break;
  }
  return [...seen];
}

/** 年份越界视为归一化失败（epoch 占位值、漂移到 2100+、早于 1900 的噪声），返回 null 不落库 */
export function isPlausibleDate(parsed: Date): boolean {
  if (Number.isNaN(parsed.getTime())) return false;
  if (parsed.getTime() === 0) return false;
  const year = parsed.getUTCFullYear();
  return year >= 1900 && year <= 2100;
}

/** 请求级 occurredAt 解析：非法值回退 null（由提取时间接管） */
export function toOccurredAt(value: string | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return isPlausibleDate(parsed) ? parsed : null;
}

/** 提取时间优先、请求/上卷时间兜底 */
export function pickOccurredAt(
  extractedIso: string,
  fallback: Date | null,
): Date | null {
  if (extractedIso.length > 0) {
    const parsed = new Date(extractedIso);
    if (isPlausibleDate(parsed)) return parsed;
  }
  return fallback;
}

/** v1.47.0 区间终点：合法且严格晚于已定起点才保留，否则视为单点事件 */
export function pickOccurredEnd(
  extractedIso: string,
  start: Date | null,
): Date | null {
  if (start === null || extractedIso.length === 0) return null;
  const parsed = new Date(extractedIso);
  if (!isPlausibleDate(parsed)) return null;
  return parsed.getTime() > start.getTime() ? parsed : null;
}

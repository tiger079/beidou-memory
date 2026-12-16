/**
 * 建卡候选池控制台读写（v1.49.0 阶段 6 评审）：
 * list 只读分页；accept/merge 委派给 SkillAutogenService（与 mode=auto 共用
 * skill-candidate-accept.ts 的入库路径）；reject 只改候选行自身（候选行即审计）。
 */
import {
  BadRequestException,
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
import { and, count, desc, eq } from 'drizzle-orm';
import type {
  PageResult,
  SkillCandidateDecideResult,
  SkillCandidateEvidence,
  SkillCandidateView,
  SkillCardDraft,
  SkillClassifierAction,
  SkillClassifierVerdict,
  SkillVerifierResult,
} from '@shared/api.interface';
import {
  isSkillCandidateStatus,
  isSkillClassifierAction,
} from '@shared/api.interface';
import { skillCandidates } from '@server/database/schema';
import { SkillAutogenService } from '../memory/skill-auto/skill-autogen.service';
import { normalizeDraft } from '../memory/skill-auto/skill-draft.util';
import { toIso } from './serialize.util';

type CandidateRow = typeof skillCandidates.$inferSelect;

const EMPTY_DRAFT = (name: string): SkillCardDraft => ({
  name,
  trigger: [],
  steps: [],
  parameters: [],
  examples: [],
  preconditions: [],
  preference: [],
  antiPattern: [],
  verification: [],
  invalidators: [],
});

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function stringArrayOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item: unknown): item is string => typeof item === 'string')
    : [];
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function toDraft(value: unknown, fallbackName: string): SkillCardDraft {
  const draft = normalizeDraft(value);
  return draft ?? EMPTY_DRAFT(fallbackName);
}

function toClassifier(value: unknown): SkillClassifierVerdict {
  const record = asRecord(value) ?? {};
  const rawAction = typeof record.action === 'string' ? record.action : '';
  // verify_failed 行落库的分类器快照 action='skip'（不在四值枚举内），展示侧降级 create
  const action: SkillClassifierAction = isSkillClassifierAction(rawAction)
    ? rawAction
    : 'create';
  const similarCardIds = stringArrayOf(record.similarCardIds);
  const similarity = numberOrUndefined(record.similarity);
  const targetId =
    typeof record.targetId === 'string' && record.targetId.length > 0
      ? record.targetId
      : undefined;
  return {
    action,
    reason: typeof record.reason === 'string' ? record.reason : '',
    support: numberOrUndefined(record.support) ?? 0,
    gain: numberOrUndefined(record.gain) ?? 0,
    ...(similarCardIds.length > 0 ? { similarCardIds } : {}),
    ...(similarity !== undefined ? { similarity } : {}),
    ...(targetId !== undefined ? { targetId } : {}),
  };
}

function toVerifier(value: unknown): SkillVerifierResult | null {
  const record = asRecord(value);
  if (record === null) return null;
  return {
    toolCoverage: numberOrUndefined(record.toolCoverage) ?? 0,
    resonance: numberOrUndefined(record.resonance) ?? 0,
    structural: record.structural === true,
    refsAlive: record.refsAlive === true,
    passed: record.passed === true,
    ...(typeof record.failReason === 'string'
      ? { failReason: record.failReason }
      : {}),
  };
}

function toEvidence(value: unknown): SkillCandidateEvidence {
  const record = asRecord(value) ?? {};
  return {
    memoryIds: stringArrayOf(record.memoryIds),
    episodeIds: stringArrayOf(record.episodeIds),
    toolWhitelist: stringArrayOf(record.toolWhitelist),
  };
}

function toCandidateView(row: CandidateRow): SkillCandidateView {
  return {
    id: row.id,
    bankId: row.bankId,
    status: isSkillCandidateStatus(row.status) ? row.status : 'pending',
    name: row.name,
    fingerprint: row.fingerprint,
    draft: toDraft(row.draftJson, row.name),
    classifier: toClassifier(row.classifierJson),
    verifier: toVerifier(row.verifierJson),
    evidence: toEvidence(row.evidenceJson),
    rejectReason: row.rejectReason,
    skillId: row.skillId,
    decidedAt: row.decidedAt ? toIso(row.decidedAt) : null,
    createdAt: toIso(row.createdAt),
  };
}

@Injectable()
export class SkillCandidatesConsoleService {
  private readonly logger = new Logger(SkillCandidatesConsoleService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly skillAutogenService: SkillAutogenService,
  ) {}

  /** 候选池列表：按 bank + status 过滤，创建时间倒序分页 */
  async list(
    bankId: string,
    status: string | undefined,
    page: number,
    pageSize: number,
  ): Promise<PageResult<SkillCandidateView>> {
    const conditions = [eq(skillCandidates.bankId, bankId)];
    if (status !== undefined && isSkillCandidateStatus(status)) {
      conditions.push(eq(skillCandidates.status, status));
    }
    const where = and(...conditions);
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(skillCandidates)
      .where(where);
    const rows: CandidateRow[] = await this.db
      .select()
      .from(skillCandidates)
      .where(where)
      .orderBy(desc(skillCandidates.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return {
      items: rows.map(toCandidateView),
      total,
      page,
      pageSize,
    };
  }

  /** 接受入库：草稿→writeSkillCard 同名归并天然路径，候选置 accepted */
  async accept(
    bankId: string,
    id: string,
    userId: string,
  ): Promise<SkillCandidateDecideResult> {
    return this.skillAutogenService.acceptCandidate(bankId, id, userId);
  }

  /** 归并到指定旧卡：把草稿名替换为目标卡名，触发同名归并，候选置 merged */
  async mergeTo(
    bankId: string,
    id: string,
    targetSkillId: string | undefined,
    userId: string,
  ): Promise<SkillCandidateDecideResult> {
    if (targetSkillId === undefined || targetSkillId.trim().length === 0) {
      throw new BadRequestException('缺少归并目标技能卡 id');
    }
    return this.skillAutogenService.acceptCandidate(
      bankId,
      id,
      userId,
      targetSkillId,
    );
  }

  /** 驳回：只改候选行（候选无 skillId，候选行自身即审计），同指纹 30 天冷却由扫描侧读取 */
  async reject(
    bankId: string,
    id: string,
    reason: string,
    userId: string,
  ): Promise<SkillCandidateDecideResult> {
    const trimmed = reason.trim();
    if (trimmed.length === 0) {
      throw new BadRequestException('驳回原因不能为空');
    }
    const rows = await this.db
      .select({ id: skillCandidates.id, status: skillCandidates.status })
      .from(skillCandidates)
      .where(
        and(eq(skillCandidates.id, id), eq(skillCandidates.bankId, bankId)),
      )
      .limit(1);
    const row = rows[0];
    if (row === undefined) {
      throw new NotFoundException('建卡候选不存在');
    }
    if (row.status !== 'pending') {
      throw new ConflictException(`候选当前状态为 ${row.status}，不可驳回`);
    }
    const updated = await this.db
      .update(skillCandidates)
      .set({
        status: 'rejected',
        rejectReason: trimmed.slice(0, 500),
        decidedAt: new Date(),
        ...(userId.length > 0 ? { decidedBy: userId } : {}),
      })
      .where(
        and(
          eq(skillCandidates.id, id),
          eq(skillCandidates.bankId, bankId),
          eq(skillCandidates.status, 'pending'),
        ),
      )
      .returning({ id: skillCandidates.id });
    if (updated.length === 0) {
      throw new ConflictException('候选已被并发评审，请刷新后重试');
    }
    this.logger.log(
      `候选驳回 candidateId=${id} reason=${trimmed.slice(0, 120)}`,
    );
    return { candidateId: id, status: 'rejected', skillId: null };
  }
}

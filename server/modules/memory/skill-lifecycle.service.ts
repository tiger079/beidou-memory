import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type {
  SkillCardActionResult,
  SkillCardStatus,
  SkillTrialOutcome,
  SkillTrialResult,
} from '@shared/api.interface';
import { skillCards, skillEvents } from '@server/database/schema';
import {
  clamp01,
  foldEta,
  getSkillLifecycleParams,
  type SkillLifecycleParams,
} from './skill-lifecycle.config';
import { sanitizeUtf8 } from './text-sanitize';
import { SkillRepairService } from './skill-auto/skill-repair.service';
import { EvolutionLedgerService } from './evolution-ledger.service';

interface TransitionOutcome {
  to: SkillCardStatus;
  reason: 'trials_met' | 'trials_exhausted' | 'eta_below_archive';
}

@Injectable()
export class SkillLifecycleService {
  private readonly logger = new Logger(SkillLifecycleService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    /** 失败驱动 repair 旁路（repair 不依赖 lifecycle，方向安全） */
    @Optional()
    private readonly skillRepairService?: SkillRepairService,
    /** 进化账本：trial 接受后检查已接受试验的回滚阈值（不依赖 lifecycle，方向安全） */
    @Optional()
    private readonly evolutionLedger?: EvolutionLedgerService,
  ) {}

  /**
   * trial 上报（同步处理）：幂等判定 → 计数 + 先验折叠更新 η →
   * 状态迁移评估 → 事件落库。同一 agentId+skillCardId+occurredAt 重复上报返回 duplicate。
   */
  async applyTrial(
    bankId: string,
    skillCardId: string,
    agentId: string,
    outcome: SkillTrialOutcome,
    note?: string,
    occurredAt?: string,
  ): Promise<SkillTrialResult> {
    const params = getSkillLifecycleParams();
    let occurredIso: string;
    if (occurredAt !== undefined) {
      const parsedOccurredAt = new Date(occurredAt);
      const dayPart = /^(\d{4})-(\d{2})-(\d{2})/.exec(occurredAt);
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
      if (!Number.isFinite(parsedOccurredAt.getTime()) || invalidCalendar) {
        throw new BadRequestException(`occurredAt 不是合法日期: ${occurredAt}`);
      }
      occurredIso = parsedOccurredAt.toISOString();
    } else {
      occurredIso = new Date().toISOString();
    }
    const cleanNote =
      note !== undefined ? sanitizeUtf8(note).slice(0, 500) : null;

    const result = await this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(skillCards)
        .where(and(eq(skillCards.id, skillCardId), eq(skillCards.bankId, bankId)))
        .limit(1)
        .for('update');
      if (rows.length === 0) throw new NotFoundException('技能卡不存在');
      const card = rows[0];

      // archived 仅控制台手工复健可恢复，归档卡不再接受 trial 计数
      if (this.coerceStatus(card.status) === 'archived') {
        throw new BadRequestException(
          '技能卡已归档，请先复健后再上报试验',
        );
      }

      // 幂等：同 agentId + occurredAt 的 trial 事件已存在则不重复计数
      const dupRows = await tx
        .select({ id: skillEvents.id })
        .from(skillEvents)
        .where(
          and(
            eq(skillEvents.skillId, skillCardId),
            eq(skillEvents.eventType, 'trial'),
            sql`${skillEvents.payloadJson}->>'agentId' = ${agentId}`,
            sql`${skillEvents.payloadJson}->>'occurredAt' = ${occurredIso}`,
          ),
        )
        .limit(1);
      if (dupRows.length > 0) {
        return {
          status: 'duplicate' as const,
          eta: card.eta,
          trialsAttempted: card.trialsAttempted,
          trialsPassed: card.trialsPassed,
          cardStatus: this.coerceStatus(card.status),
        };
      }

      const oldTrials = card.trialsAttempted;
      const oldPassed = card.trialsPassed;
      const newPassed = oldPassed + (outcome === 'pass' ? 1 : 0);
      const newTrials = oldTrials + 1;
      const newEta = foldEta(card.eta, oldTrials, oldPassed, newPassed, newTrials);

      const transition = this.evaluateTransition(
        this.coerceStatus(card.status),
        newTrials,
        newEta,
        params,
      );

      await tx.insert(skillEvents).values({
        bankId,
        skillId: skillCardId,
        eventType: 'trial',
        payloadJson: {
          agentId,
          outcome,
          note: cleanNote,
          occurredAt: occurredIso,
        } as Record<string, unknown>,
      });
      if (transition !== null) {
        await tx.insert(skillEvents).values({
          bankId,
          skillId: skillCardId,
          eventType: transition.to === 'active' ? 'promoted' : 'archived',
          payloadJson: {
            from: card.status,
            to: transition.to,
            etaBefore: card.eta,
            etaAfter: newEta,
            reason: transition.reason,
            trialsAttempted: newTrials,
          } as Record<string, unknown>,
        });
      }

      await tx
        .update(skillCards)
        .set({
          trialsAttempted: newTrials,
          trialsPassed: newPassed,
          eta: newEta,
          lastUsedAt: new Date(),
          status: transition !== null ? transition.to : card.status,
          updatedAt: new Date(),
        })
        .where(eq(skillCards.id, skillCardId));

      this.logger.log(
        `技能试验上报 skillId=${skillCardId} outcome=${outcome} ` +
          `η ${card.eta.toFixed(4)}→${newEta.toFixed(4)} ` +
          `attempts=${newTrials} passed=${newPassed}` +
          (transition !== null ? ` 迁移→${transition.to}(${transition.reason})` : ''),
      );
      return {
        status: 'accepted' as const,
        eta: newEta,
        trialsAttempted: newTrials,
        trialsPassed: newPassed,
        cardStatus: transition !== null ? transition.to : this.coerceStatus(card.status),
      };
    });

    // 可验证进化账本：已接受试验的回归阈值检查（独立事务、吞错不阻断上报）
    if (result.status === 'accepted') {
      await this.evolutionLedger
        ?.maybeAutoRollback(bankId, skillCardId, result.eta)
        .catch(() => undefined);
    }

    // 失败驱动 repair 旁路：事务已提交，去重/预算/吞错都在 repair 内部
    if (outcome === 'fail' && result.status === 'accepted') {
      void this.skillRepairService
        ?.maybeRepair(bankId, skillCardId)
        .catch(() => undefined);
    }
    return result;
  }

  /** 控制台点赞/点踩：η ± etaDelta（clamp [0,1]），更新后评估 active→archived */
  async applyFeedback(
    bankId: string,
    skillCardId: string,
    direction: 'up' | 'down',
  ): Promise<SkillCardActionResult> {
    const params = getSkillLifecycleParams();
    const result = await this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(skillCards)
        .where(and(eq(skillCards.id, skillCardId), eq(skillCards.bankId, bankId)))
        .limit(1)
        .for('update');
      if (rows.length === 0) throw new NotFoundException('技能卡不存在');
      const card = rows[0];
      const status = this.coerceStatus(card.status);
      const newEta = clamp01(
        card.eta + (direction === 'up' ? params.etaDelta : -params.etaDelta),
      );

      await tx.insert(skillEvents).values({
        bankId,
        skillId: skillCardId,
        eventType: direction === 'up' ? 'thumbs_up' : 'thumbs_down',
        payloadJson: {
          etaBefore: card.eta,
          etaAfter: newEta,
        } as Record<string, unknown>,
      });

      // archived 仅手工复健恢复；反馈不自动 promote/rehab，只评估 active→archived
      const transition =
        status === 'active' && newEta < params.archiveEta
          ? ({ to: 'archived' as const, reason: 'eta_below_archive' } as TransitionOutcome)
          : null;
      if (transition !== null) {
        await tx.insert(skillEvents).values({
          bankId,
          skillId: skillCardId,
          eventType: 'archived',
          payloadJson: {
            from: status,
            to: transition.to,
            etaBefore: card.eta,
            etaAfter: newEta,
            reason: transition.reason,
          } as Record<string, unknown>,
        });
      }

      await tx
        .update(skillCards)
        .set({
          eta: newEta,
          status: transition !== null ? transition.to : status,
          updatedAt: new Date(),
        })
        .where(eq(skillCards.id, skillCardId));

      return {
        eta: newEta,
        trialsAttempted: card.trialsAttempted,
        trialsPassed: card.trialsPassed,
        status: transition !== null ? transition.to : status,
      };
    });

    // 点踩计入失败信号：事务提交后旁路 repair（archived 由 repair 内部跳过）
    if (direction === 'down') {
      void this.skillRepairService
        ?.maybeRepair(bankId, skillCardId)
        .catch(() => undefined);
    }
    return result;
  }

  /** 控制台手工归档（任意非 archived 卡） */
  async manualArchive(
    bankId: string,
    skillCardId: string,
  ): Promise<SkillCardActionResult> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(skillCards)
        .where(and(eq(skillCards.id, skillCardId), eq(skillCards.bankId, bankId)))
        .limit(1)
        .for('update');
      if (rows.length === 0) throw new NotFoundException('技能卡不存在');
      const card = rows[0];
      const status = this.coerceStatus(card.status);
      if (status === 'archived') {
        throw new BadRequestException('技能卡已处于归档状态');
      }
      await tx.insert(skillEvents).values({
        bankId,
        skillId: skillCardId,
        eventType: 'archived',
        payloadJson: {
          from: status,
          to: 'archived',
          reason: 'manual',
          etaBefore: card.eta,
        } as Record<string, unknown>,
      });
      await tx
        .update(skillCards)
        .set({ status: 'archived', updatedAt: new Date() })
        .where(eq(skillCards.id, skillCardId));
      return {
        eta: card.eta,
        trialsAttempted: card.trialsAttempted,
        trialsPassed: card.trialsPassed,
        status: 'archived' as SkillCardStatus,
      };
    });
  }

  /** 控制台手工复健（仅 archived 卡） */
  async manualRehab(
    bankId: string,
    skillCardId: string,
  ): Promise<SkillCardActionResult> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(skillCards)
        .where(and(eq(skillCards.id, skillCardId), eq(skillCards.bankId, bankId)))
        .limit(1)
        .for('update');
      if (rows.length === 0) throw new NotFoundException('技能卡不存在');
      const card = rows[0];
      const status = this.coerceStatus(card.status);
      if (status !== 'archived') {
        throw new BadRequestException('仅归档状态的技能卡可复健');
      }
      await tx.insert(skillEvents).values({
        bankId,
        skillId: skillCardId,
        eventType: 'rehabbed',
        payloadJson: {
          from: 'archived',
          to: 'candidate',
          reason: 'manual',
          etaBefore: card.eta,
        } as Record<string, unknown>,
      });
      await tx
        .update(skillCards)
        .set({
          status: 'candidate',
          lastUsedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(skillCards.id, skillCardId));
      return {
        eta: card.eta,
        trialsAttempted: card.trialsAttempted,
        trialsPassed: card.trialsPassed,
        status: 'candidate' as SkillCardStatus,
      };
    });
  }

  /**
   * 闲置归档扫描（周任务槽）：candidate 卡超过 idleArchiveDays 天
   * 无任何试验/使用事件 → 自动归档（事件原因 idle）
   */
  async idleScanForBank(bankId: string): Promise<number> {
    const params = getSkillLifecycleParams();
    const cutoff = new Date(Date.now() - params.idleArchiveDays * 86400000);
    const candidates = await this.db
      .select({
        id: skillCards.id,
        eta: skillCards.eta,
        trialsAttempted: skillCards.trialsAttempted,
        trialsPassed: skillCards.trialsPassed,
      })
      .from(skillCards)
      .where(
        and(
          eq(skillCards.bankId, bankId),
          eq(skillCards.status, 'candidate'),
          lt(skillCards.createdAt, cutoff),
          or(
            isNull(skillCards.lastUsedAt),
            lt(skillCards.lastUsedAt, cutoff),
          ),
        ),
      );
    if (candidates.length === 0) return 0;
    const ids = candidates.map((c: { id: string }) => c.id);
    const activeRows = await this.db
      .selectDistinct({ skillId: skillEvents.skillId })
      .from(skillEvents)
      .where(
        and(
          inArray(skillEvents.skillId, ids),
          inArray(skillEvents.eventType, [
            'trial',
            'thumbs_up',
            'thumbs_down',
            'revised',
            'rehabbed',
          ]),
          gte(skillEvents.createdAt, cutoff),
        ),
      );
    const activeSet = new Set(
      activeRows.map((r: { skillId: string }) => r.skillId),
    );
    const idle = candidates.filter((c: { id: string }) => !activeSet.has(c.id));
    for (const card of idle) {
      await this.db.transaction(async (tx) => {
        await tx.insert(skillEvents).values({
          bankId,
          skillId: card.id,
          eventType: 'archived',
          payloadJson: {
            from: 'candidate',
            to: 'archived',
            reason: 'idle',
            idleDays: params.idleArchiveDays,
          } as Record<string, unknown>,
        });
        await tx
          .update(skillCards)
          .set({ status: 'archived', updatedAt: new Date() })
          .where(eq(skillCards.id, card.id));
      });
    }
    if (idle.length > 0) {
      this.logger.log(`闲置归档扫描：记忆库 ${bankId} 归档 ${idle.length} 张 candidate 卡`);
    }
    return idle.length;
  }

  /** 状态迁移评估：仅 η 与试验数驱动；archived 只经手工复健出栈 */
  private evaluateTransition(
    status: SkillCardStatus,
    trialsAttempted: number,
    eta: number,
    params: SkillLifecycleParams,
  ): TransitionOutcome | null {
    if (status === 'candidate' && trialsAttempted >= params.candidateTrials) {
      return eta >= params.minEtaForRetrieval
        ? { to: 'active', reason: 'trials_met' }
        : { to: 'archived', reason: 'trials_exhausted' };
    }
    if (status === 'active' && eta < params.archiveEta) {
      return { to: 'archived', reason: 'eta_below_archive' };
    }
    return null;
  }

  private coerceStatus(raw: string): SkillCardStatus {
    return raw === 'active' || raw === 'archived' ? raw : 'candidate';
  }
}

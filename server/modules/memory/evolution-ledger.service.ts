/**
 * 可验证自我进化账本（技能卡）：预注册 → 回放/消融裁决 → 接受或自动/手动回滚。
 *
 * 借鉴 cortico-self-evo 的 Step 5 账本语义，但运行在北斗的 PG + 技能卡生命周期上：
 * - 只对自动生成/修复/归并卡开放；人工上报（origin=manual）与 pinned 属红线，拒绝注册
 * - 基线/候选快照 + 规范化哈希 + 预测 + 回滚阈值 + 保护标记一起落 evolution_trials
 * - 回放语料是 skill_events 的 trial 历史（确定性、零 LLM）
 * - 接受后的试验由 SkillLifecycleService 在每次 trial 后调用 maybeAutoRollback 检查阈值
 * - 回滚恢复基线快照（内容 + status + η + 试验计数），当前内容仍先进 contentHistory
 */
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
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
} from 'drizzle-orm';
import {
  evolutionTrials,
  skillCards,
  skillEvents,
} from '@server/database/schema';
import type {
  EvolutionAblationCard,
  EvolutionAblationReport,
  EvolutionAction,
  EvolutionRegisterReq,
  EvolutionRollbackThresholds,
  EvolutionTrialListResult,
  EvolutionTrialStatus,
  EvolutionTrialView,
} from '@shared/api.interface';
import {
  isEvolutionAction,
  isEvolutionTrialStatus,
} from '@shared/api.interface';
import {
  appendSkillCardHistory,
  captureSkillCardSnapshot as captureHistorySnapshot,
  coerceSkillCardHistory,
} from './skill-card-history';
import { getSkillLifecycleParams } from './skill-lifecycle.config';
import {
  captureSkillCardSnapshot,
  coerceSkillCardSnapshot,
  isProtectedSkillCard,
  snapshotToSkillCardUpdate,
  type SkillCardSnapshot,
} from './evolution/skill-card-snapshot';
import {
  buildAblationCard,
  evaluateArchiveTrial,
  evaluateRestoreTrial,
  evaluateRollbackTrigger,
  hashSnapshot,
  parseTrialRecords,
  type EvolutionVerdict,
  type TrialEventLike,
} from './evolution/evolution-replay';
import { sanitizeUtf8 } from './text-sanitize';

type SkillCardRow = typeof skillCards.$inferSelect;
type EvolutionTrialRow = typeof evolutionTrials.$inferSelect;
type DbTx = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0];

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

@Injectable()
export class EvolutionLedgerService {
  private readonly logger = new Logger(EvolutionLedgerService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  /** 预注册试验：快照基线/候选 + 计算哈希 + 写预测与回滚阈值，不改变技能卡 */
  async registerTrial(
    bankId: string,
    dto: EvolutionRegisterReq,
  ): Promise<EvolutionTrialView> {
    if (!isEvolutionAction(dto.action)) {
      throw new BadRequestException('不支持的进化动作（支持 archive / restore_version）');
    }
    const action = dto.action;
    return this.db.transaction(async (tx) => {
      const cardRows = await tx
        .select()
        .from(skillCards)
        .where(
          and(eq(skillCards.id, dto.targetId), eq(skillCards.bankId, bankId)),
        )
        .limit(1)
        .for('update');
      const card = cardRows[0];
      if (!card) throw new NotFoundException('目标技能卡不存在');
      const baseline = captureSkillCardSnapshot(card);
      if (isProtectedSkillCard(baseline)) {
        throw new BadRequestException(
          '人工上报/固定的技能卡属于安全红线，不参与自动进化试验',
        );
      }
      if (baseline.status === 'archived') {
        throw new BadRequestException('技能卡已归档，无需再发起退役试验');
      }
      const pending = await tx
        .select({ id: evolutionTrials.id })
        .from(evolutionTrials)
        .where(
          and(
            eq(evolutionTrials.bankId, bankId),
            eq(evolutionTrials.targetId, dto.targetId),
            eq(evolutionTrials.status, 'registered'),
          ),
        )
        .limit(1);
      if (pending.length > 0) {
        throw new BadRequestException(
          '该技能卡已有未评估的预注册试验，请先评估后再发起新试验',
        );
      }

      let candidate: SkillCardSnapshot;
      if (action === 'archive') {
        candidate = { ...baseline, status: 'archived' };
      } else {
        if (
          typeof dto.version !== 'number' ||
          !Number.isInteger(dto.version) ||
          dto.version < 1
        ) {
          throw new BadRequestException(
            'restore_version 需要提供历史版本号 version',
          );
        }
        const history = coerceSkillCardHistory(card.contentHistory);
        const target = history.find(
          (entry) => entry.version === dto.version,
        );
        if (!target) {
          throw new BadRequestException(
            `历史版本 v${dto.version} 不存在（仅保留最近 20 个版本）`,
          );
        }
        candidate = {
          ...baseline,
          invocationGuide: target.invocationGuide,
          procedure: target.procedure,
          parameters: target.parameters,
          examples: target.examples,
          decisionGuidance: target.decisionGuidance,
          restoredFromVersion: dto.version,
        };
      }
      const baselineHash = hashSnapshot(baseline);
      const candidateHash = hashSnapshot(candidate);
      if (baselineHash === candidateHash) {
        throw new BadRequestException('候选内容与当前一致，无需预注册试验');
      }

      const prediction: Record<string, unknown> =
        asRecord(dto.prediction) ?? {};
      const rollbackThresholds: EvolutionRollbackThresholds = {
        maxEtaDrop: 0.2,
        minNewTrials: 2,
        ...(asRecord(dto.rollbackThresholds) ?? {}),
      };
      const proposalId =
        (dto.proposalId ?? '').trim() ||
        `${action === 'archive' ? 'prop-retire' : 'prop-restore'}-${dto.targetId.slice(0, 8)}`;
      const category = (dto.category ?? '').trim() || 'skill_card_evolution';
      const inserted = await tx
        .insert(evolutionTrials)
        .values({
          bankId,
          proposalId: sanitizeUtf8(proposalId).slice(0, 128),
          category: sanitizeUtf8(category).slice(0, 64),
          targetType: 'skill_card',
          targetId: dto.targetId,
          action,
          status: 'registered',
          baselineHash,
          candidateHash,
          baselineSnapshot: baseline,
          candidateSnapshot: candidate,
          predictionJson: prediction,
          rollbackThresholdsJson: rollbackThresholds,
          guardrailsJson: {
            protectedRedline: false,
            requiresReplayAcceptance: true,
          },
          measuredDeltaJson: {},
          decisionReasonsJson: [],
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new BadRequestException('进化试验预注册失败');
      this.logger.log(
        `进化试验预注册 trial=${row.id} bank=${bankId} skill=${dto.targetId} ` +
          `action=${action} baseline=${baselineHash.slice(0, 8)} candidate=${candidateHash.slice(0, 8)}`,
      );
      return this.toView(row, card.name);
    });
  }

  /** 评估预注册试验：回放/消融裁决 → 接受（应用候选）或拒绝（保持原样） */
  async evaluateTrial(
    bankId: string,
    trialId: string,
  ): Promise<EvolutionTrialView> {
    return this.db.transaction(async (tx) => {
      const trialRows = await tx
        .select()
        .from(evolutionTrials)
        .where(
          and(
            eq(evolutionTrials.id, trialId),
            eq(evolutionTrials.bankId, bankId),
          ),
        )
        .limit(1)
        .for('update');
      const trial = trialRows[0];
      if (!trial) throw new NotFoundException('进化试验不存在');
      if (trial.status !== 'registered') {
        throw new BadRequestException(
          `仅已预注册（registered）的试验可评估（当前 ${trial.status}）`,
        );
      }
      const cardRows = await tx
        .select()
        .from(skillCards)
        .where(
          and(
            eq(skillCards.id, trial.targetId),
            eq(skillCards.bankId, bankId),
          ),
        )
        .limit(1)
        .for('update');
      const card = cardRows[0];
      if (!card) {
        const failed = await tx
          .update(evolutionTrials)
          .set({
            status: 'rejected',
            decisionReasonsJson: ['target_not_found'],
            measuredDeltaJson: {},
            evaluatedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(evolutionTrials.id, trialId))
          .returning();
        return this.toView(failed[0] ?? trial, null);
      }
      if (isProtectedSkillCard(captureSkillCardSnapshot(card))) {
        throw new BadRequestException(
          '红线保护：目标技能卡已被人工接管，拒绝自动进化',
        );
      }
      const baseline = coerceSkillCardSnapshot(trial.baselineSnapshot);
      const candidate = coerceSkillCardSnapshot(trial.candidateSnapshot);
      if (!baseline || !candidate) {
        throw new BadRequestException('试验快照损坏，无法评估');
      }
      const prediction = asRecord(trial.predictionJson) ?? {};
      const events = await tx
        .select({
          eventType: skillEvents.eventType,
          payloadJson: skillEvents.payloadJson,
          createdAt: skillEvents.createdAt,
        })
        .from(skillEvents)
        .where(
          and(
            eq(skillEvents.skillId, trial.targetId),
            eq(skillEvents.bankId, bankId),
          ),
        )
        .orderBy(asc(skillEvents.createdAt));
      const records = parseTrialRecords(events);
      let verdict: EvolutionVerdict;
      if (trial.action === 'archive') {
        verdict = evaluateArchiveTrial({
          baseline,
          candidate,
          trials: records,
          prediction,
          defaultMaxEta: getSkillLifecycleParams().archiveEta,
        });
      } else if (trial.action === 'restore_version') {
        verdict = evaluateRestoreTrial({
          baseline,
          candidate,
          baselineHash: trial.baselineHash,
          candidateHash: trial.candidateHash,
          prediction,
        });
      } else {
        throw new BadRequestException(`不支持的进化动作 ${trial.action}`);
      }

      const now = new Date();
      if (!verdict.accepted) {
        const rejected = await tx
          .update(evolutionTrials)
          .set({
            status: 'rejected',
            measuredDeltaJson: verdict.measuredDelta,
            decisionReasonsJson: verdict.reasons,
            evaluatedAt: now,
            updatedAt: now,
          })
          .where(eq(evolutionTrials.id, trialId))
          .returning();
        this.logger.log(
          `进化试验拒绝 trial=${trialId} action=${trial.action} 原因=${verdict.reasons.join(',')}`,
        );
        return this.toView(rejected[0] ?? trial, card.name);
      }

      if (trial.action === 'archive') {
        await tx.insert(skillEvents).values({
          bankId,
          skillId: trial.targetId,
          eventType: 'archived',
          payloadJson: {
            from: card.status,
            to: 'archived',
            reason: 'evolution_trial',
            evolutionTrialId: trial.id,
            etaBefore: card.eta,
            baselineHash: trial.baselineHash,
            candidateHash: trial.candidateHash,
          } as Record<string, unknown>,
        });
        await tx
          .update(skillCards)
          .set({ status: 'archived', updatedAt: now })
          .where(eq(skillCards.id, trial.targetId));
      } else {
        const nextHistory = appendSkillCardHistory(
          card.contentHistory,
          captureHistorySnapshot(card, 'restore'),
        );
        await tx
          .update(skillCards)
          .set({
            ...snapshotToSkillCardUpdate({
              ...candidate,
              status: card.status as SkillCardSnapshot['status'],
              eta: card.eta,
              trialsAttempted: card.trialsAttempted,
              trialsPassed: card.trialsPassed,
            }),
            version: card.version + 1,
            contentHistory: nextHistory,
            updatedAt: now,
          })
          .where(eq(skillCards.id, trial.targetId));
        await tx.insert(skillEvents).values({
          bankId,
          skillId: trial.targetId,
          eventType: 'restored',
          payloadJson: {
            version: card.version + 1,
            restoredFrom: candidate.restoredFromVersion ?? null,
            evolutionTrialId: trial.id,
            etaBefore: card.eta,
          } as Record<string, unknown>,
        });
      }
      const accepted = await tx
        .update(evolutionTrials)
        .set({
          status: 'accepted',
          measuredDeltaJson: verdict.measuredDelta,
          decisionReasonsJson: verdict.reasons,
          evaluatedAt: now,
          updatedAt: now,
        })
        .where(eq(evolutionTrials.id, trialId))
        .returning();
      this.logger.log(
        `进化试验接受 trial=${trialId} action=${trial.action} skill=${trial.targetId}`,
      );
      return this.toView(accepted[0] ?? trial, card.name);
    });
  }

  /** 手动回滚：仅已接受试验可回滚，恢复基线快照并写 restored 事件 */
  async rollbackTrial(
    bankId: string,
    trialId: string,
    reason?: string,
  ): Promise<EvolutionTrialView> {
    return this.db.transaction(async (tx) => {
      const trialRows = await tx
        .select()
        .from(evolutionTrials)
        .where(
          and(
            eq(evolutionTrials.id, trialId),
            eq(evolutionTrials.bankId, bankId),
          ),
        )
        .limit(1)
        .for('update');
      const trial = trialRows[0];
      if (!trial) throw new NotFoundException('进化试验不存在');
      if (trial.status !== 'accepted') {
        throw new BadRequestException(
          `仅已接受（accepted）的试验可回滚（当前 ${trial.status}）`,
        );
      }
      const cardRows = await tx
        .select()
        .from(skillCards)
        .where(
          and(
            eq(skillCards.id, trial.targetId),
            eq(skillCards.bankId, bankId),
          ),
        )
        .limit(1)
        .for('update');
      const card = cardRows[0];
      if (!card) throw new NotFoundException('目标技能卡不存在');
      const baseline = coerceSkillCardSnapshot(trial.baselineSnapshot);
      if (!baseline) {
        throw new BadRequestException('基线快照损坏，无法回滚');
      }
      await this.applyRollback(
        tx,
        bankId,
        card,
        trial,
        baseline,
        reason?.trim() || 'manual_rollback',
        false,
      );
      const latest = await tx
        .select()
        .from(evolutionTrials)
        .where(eq(evolutionTrials.id, trialId))
        .limit(1);
      this.logger.log(
        `进化试验手动回滚 trial=${trialId} skill=${trial.targetId} reason=${reason ?? ''}`,
      );
      return this.toView(latest[0] ?? trial, card.name);
    });
  }

  /**
   * 试验上报后的自动回滚钩子：查该卡已接受试验的回滚阈值，
   * 新试验数达标且 η 跌幅/通过率触发即恢复基线快照并标记 rolled_back。
   * 独立事务执行，失败只 warn，不阻断 trial 上报本身。
   */
  async maybeAutoRollback(
    bankId: string,
    skillCardId: string,
    currentEta: number,
  ): Promise<boolean> {
    try {
      return await this.db.transaction(async (tx) => {
        const accepted = await tx
          .select()
          .from(evolutionTrials)
          .where(
            and(
              eq(evolutionTrials.bankId, bankId),
              eq(evolutionTrials.targetId, skillCardId),
              eq(evolutionTrials.status, 'accepted'),
            ),
          )
          .orderBy(desc(evolutionTrials.evaluatedAt))
          .limit(5);
        if (accepted.length === 0) return false;
        for (const trial of accepted) {
          const baseline = coerceSkillCardSnapshot(trial.baselineSnapshot);
          if (!baseline) continue;
          const evaluatedAt = trial.evaluatedAt ?? trial.createdAt;
          const thresholdRecord =
            asRecord(trial.rollbackThresholdsJson) ?? {};
          const thresholds: EvolutionRollbackThresholds = {
            maxEtaDrop:
              typeof thresholdRecord.maxEtaDrop === 'number'
                ? thresholdRecord.maxEtaDrop
                : undefined,
            minNewTrials:
              typeof thresholdRecord.minNewTrials === 'number'
                ? thresholdRecord.minNewTrials
                : undefined,
            minPassRate:
              typeof thresholdRecord.minPassRate === 'number'
                ? thresholdRecord.minPassRate
                : undefined,
            maxTokenIncrease:
              typeof thresholdRecord.maxTokenIncrease === 'number'
                ? thresholdRecord.maxTokenIncrease
                : undefined,
          };
          const newEvents = await tx
            .select({
              payloadJson: skillEvents.payloadJson,
              createdAt: skillEvents.createdAt,
            })
            .from(skillEvents)
            .where(
              and(
                eq(skillEvents.bankId, bankId),
                eq(skillEvents.skillId, skillCardId),
                eq(skillEvents.eventType, 'trial'),
                gt(skillEvents.createdAt, evaluatedAt),
              ),
            )
            .orderBy(asc(skillEvents.createdAt));
          const records = parseTrialRecords(
            newEvents.map(
              (ev: {
                payloadJson: unknown;
                createdAt: Date;
              }): TrialEventLike => ({
                eventType: 'trial',
                payloadJson: ev.payloadJson,
                createdAt: ev.createdAt,
              }),
            ),
          );
          const check = evaluateRollbackTrigger({
            thresholds,
            baselineEta: baseline.eta,
            currentEta,
            newTrials: records.length,
            newPassed: records.filter((r) => r.outcome === 'pass').length,
          });
          if (!check.triggered) continue;
          const cardRows = await tx
            .select()
            .from(skillCards)
            .where(
              and(
                eq(skillCards.id, skillCardId),
                eq(skillCards.bankId, bankId),
              ),
            )
            .limit(1)
            .for('update');
          const card = cardRows[0];
          if (!card) continue;
          await this.applyRollback(
            tx,
            bankId,
            card,
            trial,
            baseline,
            check.reasons.join(','),
            true,
          );
          this.logger.warn(
            `进化试验自动回滚 trial=${trial.id} skill=${skillCardId} 原因=${check.reasons.join(',')}`,
          );
          return true;
        }
        return false;
      });
    } catch (error) {
      this.logger.warn(
        `进化试验自动回滚检查失败（不阻断试验上报）: ${
          error instanceof Error ? error.stack : String(error)
        }`,
      );
      return false;
    }
  }

  async listTrials(
    bankId: string,
    status: string | undefined,
    page: number,
    pageSize: number,
  ): Promise<EvolutionTrialListResult> {
    const conditions = [eq(evolutionTrials.bankId, bankId)];
    if (status !== undefined && isEvolutionTrialStatus(status)) {
      conditions.push(eq(evolutionTrials.status, status));
    }
    const where = and(...conditions);
    const [totalRow] = await this.db
      .select({ total: count() })
      .from(evolutionTrials)
      .where(where);
    const rows = await this.db
      .select()
      .from(evolutionTrials)
      .where(where)
      .orderBy(desc(evolutionTrials.createdAt), desc(evolutionTrials.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const nameById = await this.loadTargetNames(bankId, rows);
    return {
      items: rows.map((row) =>
        this.toView(row, nameById.get(row.targetId) ?? null),
      ),
      total: Number(totalRow?.total ?? 0),
      page,
      pageSize,
    };
  }

  async getTrial(bankId: string, trialId: string): Promise<EvolutionTrialView> {
    const rows = await this.db
      .select()
      .from(evolutionTrials)
      .where(
        and(
          eq(evolutionTrials.id, trialId),
          eq(evolutionTrials.bankId, bankId),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException('进化试验不存在');
    const nameById = await this.loadTargetNames(bankId, [row]);
    return this.toView(row, nameById.get(row.targetId) ?? null);
  }

  /** 消融裁判报告：全部技能卡按试验回放算边际效用，给出保留/建议退役/红线保护 */
  async ablationReport(bankId: string): Promise<EvolutionAblationReport> {
    const cards = await this.db
      .select()
      .from(skillCards)
      .where(eq(skillCards.bankId, bankId))
      .orderBy(asc(skillCards.name));
    const ids = cards.map((card) => card.id);
    const eventsBySkill = new Map<string, TrialEventLike[]>();
    if (ids.length > 0) {
      const events = await this.db
        .select({
          skillId: skillEvents.skillId,
          eventType: skillEvents.eventType,
          payloadJson: skillEvents.payloadJson,
          createdAt: skillEvents.createdAt,
        })
        .from(skillEvents)
        .where(
          and(
            eq(skillEvents.bankId, bankId),
            eq(skillEvents.eventType, 'trial'),
            inArray(skillEvents.skillId, ids),
          ),
        )
        .orderBy(asc(skillEvents.createdAt));
      for (const ev of events) {
        const list = eventsBySkill.get(ev.skillId) ?? [];
        list.push({
          eventType: ev.eventType,
          payloadJson: ev.payloadJson,
          createdAt: ev.createdAt,
        });
        eventsBySkill.set(ev.skillId, list);
      }
    }
    const reportCards: EvolutionAblationCard[] = cards.map((card) => {
      const snapshot = captureSkillCardSnapshot(card);
      const records = parseTrialRecords(eventsBySkill.get(card.id) ?? []);
      return buildAblationCard({
        skillCardId: card.id,
        name: card.name,
        status: snapshot.status,
        snapshot,
        trials: records,
      });
    });
    return {
      bankId,
      generatedAt: new Date().toISOString(),
      cards: reportCards,
      totals: {
        cards: reportCards.length,
        retireCandidates: reportCards.filter(
          (card) => card.verdict === 'retire_candidate',
        ).length,
        protectedCards: reportCards.filter(
          (card) => card.verdict === 'protected_redline',
        ).length,
        estTokens: reportCards.reduce(
          (sum, card) => sum + card.estTokens,
          0,
        ),
      },
    };
  }

  private async applyRollback(
    tx: DbTx,
    bankId: string,
    card: SkillCardRow,
    trial: EvolutionTrialRow,
    baseline: SkillCardSnapshot,
    reason: string,
    auto: boolean,
  ): Promise<void> {
    const now = new Date();
    const nextHistory = appendSkillCardHistory(
      card.contentHistory,
      captureHistorySnapshot(card, 'restore'),
    );
    await tx
      .update(skillCards)
      .set({
        ...snapshotToSkillCardUpdate(baseline),
        version: card.version + 1,
        contentHistory: nextHistory,
        updatedAt: now,
      })
      .where(eq(skillCards.id, card.id));
    await tx.insert(skillEvents).values({
      bankId,
      skillId: card.id,
      eventType: 'restored',
      payloadJson: {
        version: card.version + 1,
        restoredFrom: baseline.version,
        evolutionTrialId: trial.id,
        evolutionRollback: true,
        autoRollback: auto,
        reason,
      } as Record<string, unknown>,
    });
    const reasons = stringArrayOf(trial.decisionReasonsJson);
    const measured = asRecord(trial.measuredDeltaJson) ?? {};
    await tx
      .update(evolutionTrials)
      .set({
        status: 'rolled_back',
        decisionReasonsJson: [
          ...reasons,
          `${auto ? 'auto_rollback' : 'manual_rollback'}:${reason}`,
        ],
        measuredDeltaJson: {
          ...measured,
          rollback: {
            at: now.toISOString(),
            reason,
            auto,
            restoredToVersion: baseline.version,
          },
        },
        updatedAt: now,
      })
      .where(eq(evolutionTrials.id, trial.id));
  }

  private async loadTargetNames(
    bankId: string,
    rows: EvolutionTrialRow[],
  ): Promise<Map<string, string>> {
    const ids = [...new Set(rows.map((row) => row.targetId))];
    const map = new Map<string, string>();
    if (ids.length === 0) return map;
    const cards = await this.db
      .select({ id: skillCards.id, name: skillCards.name })
      .from(skillCards)
      .where(and(eq(skillCards.bankId, bankId), inArray(skillCards.id, ids)));
    for (const card of cards) map.set(card.id, card.name);
    return map;
  }

  private toView(
    row: EvolutionTrialRow,
    targetName: string | null,
  ): EvolutionTrialView {
    const status: EvolutionTrialStatus = isEvolutionTrialStatus(row.status)
      ? row.status
      : 'registered';
    const action: EvolutionAction = isEvolutionAction(row.action)
      ? row.action
      : 'archive';
    return {
      id: row.id,
      bankId: row.bankId,
      proposalId: row.proposalId,
      category: row.category,
      targetType: 'skill_card',
      targetId: row.targetId,
      targetName,
      action,
      status,
      baselineHash: row.baselineHash,
      candidateHash: row.candidateHash,
      baselineSnapshot: asRecord(row.baselineSnapshot) ?? {},
      candidateSnapshot: asRecord(row.candidateSnapshot) ?? {},
      prediction: asRecord(row.predictionJson) ?? {},
      rollbackThresholds: asRecord(row.rollbackThresholdsJson) ?? {},
      guardrails: asRecord(row.guardrailsJson) ?? {},
      measuredDelta: asRecord(row.measuredDeltaJson) ?? {},
      decisionReasons: stringArrayOf(row.decisionReasonsJson),
      evaluatedAt: row.evaluatedAt ? row.evaluatedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

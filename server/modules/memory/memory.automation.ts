import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  Automation,
  BindTrigger,
} from '@server/platform/automation.decorator';
import { and, count, desc, eq, lt, not, sql } from 'drizzle-orm';
import {
  agents,
  banks,
  consolidationRuns,
  experiences,
  invalidatedMemoryUnits,
  mentalModels,
  observations,
  retainAudit,
  worldFacts,
} from '@server/database/schema';
import type { ReflectReq, ReflectResult } from '@shared/api.interface';
import { MentalModelRefreshService } from './mental-model-refresh.service';
import { deleteBankCascade } from './bank-cascade.shared';
import { countNetworkRows } from './memory-primitives';
import { EmbeddingHelperService } from '../ai-providers/embedding-helper.service';
import { ConsolidationService } from './consolidation.service';
import { NotifyService } from './notify.service';
import { OfflineDedupService } from './offline-dedup.service';
import { ContradictionService } from './contradiction.service';
import { SkillLifecycleService } from './skill-lifecycle.service';
import { ReflectService } from './reflect.service';
import { RetainService } from './retain.service';
import { gcContentRefs } from './content-ref.shared';
import { SkillAutogenService } from './skill-auto/skill-autogen.service';
import { SkillAutogenTriggerService } from './skill-auto/skill-autogen-trigger.service';
import { getSkillAutogenParams } from './skill-auto/skill-autogen.config';

interface RetainDrainTaskArgs {
  content: { input: string };
}

interface RetainDrainChangeEvent {
  table: string;
  type: string;
  after?: { id?: string };
}

/** record_change（task_episodes）事件载荷：bank_id 用于定位要扫描的库 */
interface EpisodeChangeEvent {
  table: string;
  type: string;
  after?: { id?: string; bank_id?: string };
}

const WEEKLY_REFLECT_QUERY = '本周重要事件、教训与信念变化';
const ANSWER_MAX_LENGTH = 2000;
const WEEKLY_CONSOLIDATE_LIMIT = 60;
/** LLM 环节最小新增记忆阈值（HMEM 起点）：低于阈值跳过该环节，省 LLM 调用 */
const WEEKLY_MIN_NEW_FOR_CONSOLIDATION = 3;
const WEEKLY_MIN_NEW_FOR_MODEL_REFRESH = 3;
const WEEKLY_MIN_RECENT_FOR_REFLECT = 2;
/** 对齐官方 maintenance 保留清理：审计/存档/运行记录保留天数 */
const RETENTION_DAYS = 90;
/** 周任务向量回填单表单批条数 */
const EMBED_BACKFILL_BATCH = 200;
/** 单次触发器最多重新排空的回收行数，避免一次触发排空过多 */
const RECLAIM_DRAIN_LIMIT = 20;

@Automation()
export class MemoryAutomationTasksService {
  private readonly logger = new Logger(MemoryAutomationTasksService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly embeddingHelper: EmbeddingHelperService,
    private readonly reflectService: ReflectService,
    private readonly consolidationService: ConsolidationService,
    private readonly notifyService: NotifyService,
    private readonly mentalModelRefreshService: MentalModelRefreshService,
    private readonly retainService: RetainService,
    private readonly offlineDedupService: OfflineDedupService,
    private readonly skillLifecycleService: SkillLifecycleService,
    private readonly contradictionService: ContradictionService,
    private readonly skillAutogenTrigger: SkillAutogenTriggerService,
    private readonly skillAutogenService: SkillAutogenService,
  ) {}

  @BindTrigger('retain_async_drain')
  async drainRetainQueue(event: RetainDrainTaskArgs): Promise<void> {
    const input = event.content.input;
    if (typeof input !== 'string') {
      this.logger.error('retain 排空触发器 input 类型错误');
      return;
    }
    let eventData: RetainDrainChangeEvent;
    try {
      eventData = JSON.parse(input);
    } catch (error) {
      this.logger.error(
        'retain 排空触发器 input 解析失败',
        error instanceof Error ? error.stack : String(error),
      );
      return;
    }
    if (eventData.table !== 'retain_audit' || eventData.type !== 'INSERT') {
      return;
    }
    const record = eventData.after;
    const auditId =
      record !== undefined && typeof record.id === 'string'
        ? record.id
        : null;
    let reclaimedIds: string[] = [];
    try {
      reclaimedIds = await this.retainService.reclaimStaleExtracting();
    } catch (error) {
      this.logger.warn(
        '回收卡死后台提取失败（不阻断本次排空）',
        error instanceof Error ? error.stack : String(error),
      );
    }
    if (auditId !== null) {
      await this.retainService.drainOne(auditId);
    }
    const toDrain: string[] = reclaimedIds.slice(0, RECLAIM_DRAIN_LIMIT);
    if (reclaimedIds.length > toDrain.length) {
      this.logger.warn(
        `回收行 ${reclaimedIds.length} 条超出单次排空上限 ` +
          `${RECLAIM_DRAIN_LIMIT}，其余等待下次触发`,
      );
    }
    for (const reclaimedId of toDrain) {
      try {
        await this.retainService.drainOne(reclaimedId);
      } catch (error) {
        this.logger.warn(
          `回收行排空失败 auditId=${reclaimedId}（继续处理其余）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  /**
   * 周期兜底：retain 排空只靠 record_change（INSERT retain_audit）触发，
   * 最后一条受理后进程中断且此后无新写入时，卡在 extracting 的行无人回收；
   * 此定时任务每 30 分钟回收一次并重新排空（发布后生效，开发态不触发）
   */
  @BindTrigger('retain_stale_reclaim')
  async reclaimStaleRetain(): Promise<void> {
    let reclaimedIds: string[] = [];
    try {
      reclaimedIds = await this.retainService.reclaimStaleExtracting();
    } catch (error) {
      this.logger.warn(
        '周期回收卡死后台提取失败',
        error instanceof Error ? error.stack : String(error),
      );
      return;
    }
    if (reclaimedIds.length === 0) {
      this.logger.log('周期回收：无卡死提取行');
      return;
    }
    const toDrain: string[] = reclaimedIds.slice(0, RECLAIM_DRAIN_LIMIT);
    if (reclaimedIds.length > toDrain.length) {
      this.logger.warn(
        `周期回收 ${reclaimedIds.length} 条超出单次排空上限 ` +
          `${RECLAIM_DRAIN_LIMIT}，其余等待下次触发`,
      );
    }
    for (const reclaimedId of toDrain) {
      try {
        await this.retainService.drainOne(reclaimedId);
      } catch (error) {
        this.logger.warn(
          `周期回收行排空失败 auditId=${reclaimedId}（继续处理其余）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  /**
   * T1 技能卡自动生成：record_change（task_episodes INSERT）触发，
   * 解析载荷 bank_id 后交给触发器（mode=off / 在途 / 阈值判断均在触发器内）。
   * 注意：@Automation 是类装饰器（无参），任务名走 BindTrigger 的 actionName。
   */
  @BindTrigger('skill_autogen_drain', {
    actionName: 'skill_autogen_scan',
    actionDesc: '技能卡自动生成扫描（record_change task_episodes）',
  })
  async drainSkillAutogen(event: RetainDrainTaskArgs): Promise<void> {
    const input = event.content.input;
    if (typeof input !== 'string') {
      this.logger.error('技能卡自动生成触发器 input 类型错误');
      return;
    }
    let eventData: EpisodeChangeEvent;
    try {
      eventData = JSON.parse(input);
    } catch (error) {
      this.logger.error(
        '技能卡自动生成触发器 input 解析失败',
        error instanceof Error ? error.stack : String(error),
      );
      return;
    }
    if (eventData.table !== 'task_episodes' || eventData.type !== 'INSERT') {
      return;
    }
    const bankId = eventData.after?.bank_id;
    if (typeof bankId !== 'string' || bankId.length === 0) return;
    try {
      this.skillAutogenTrigger.maybeRun(bankId);
    } catch (error) {
      this.logger.warn(
        `技能卡自动生成触发失败 bankId=${bankId}: ` +
          (error instanceof Error ? error.stack : String(error)),
      );
    }
  }

  @BindTrigger('weekly_reflect_beidou')
  async weeklyReflect(): Promise<void> {
    await this.cleanupTestLeftovers();
    await this.cleanupExpiredRecords();
    await this.cleanupContentRefs();
    await this.backfillEmbeddings();
    const rows: {
      bankId: string;
      bankName: string;
      creatorId: string | null;
    }[] = await this.db
      .selectDistinct({
        bankId: agents.bankId,
        bankName: banks.name,
        creatorId: banks.createdBy,
      })
      .from(agents)
      .innerJoin(banks, eq(banks.id, agents.bankId))
      .where(eq(agents.status, 'active'));

    if (rows.length === 0) {
      this.logger.log('无活跃智能体，跳过本周反思');
      return;
    }

    this.logger.log(`周期反思开始，覆盖 ${rows.length} 个记忆库`);
    let okCount = 0;
    for (const row of rows) {
      const lastConsolidation = await this.lastConsolidationAt(row.bankId);
      const newSinceConsolidation = lastConsolidation !== null
        ? await this.countNewMemories(row.bankId, lastConsolidation)
        : WEEKLY_MIN_NEW_FOR_CONSOLIDATION;
      if (newSinceConsolidation < WEEKLY_MIN_NEW_FOR_CONSOLIDATION) {
        this.logger.log(
          `记忆库 ${row.bankName} 自上次巩固新增 ${newSinceConsolidation} 条，` +
            `低于阈值 ${WEEKLY_MIN_NEW_FOR_CONSOLIDATION}，跳过本周巩固`,
        );
      } else {
        try {
          await this.consolidationService.consolidate(
            row.bankId,
            WEEKLY_CONSOLIDATE_LIMIT,
            { incremental: true },
          );
        } catch (error) {
          this.logger.error(
            `记忆库 ${row.bankName} 周巩固失败（不阻断反思）`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }
      // M3 离线去重：巩固之后、模型刷新之前，超时保护内合并精确/近似重复事实
      try {
        const dedupResult = await this.offlineDedupService.runForBank(
          row.bankId,
        );
        this.logger.log(
          `记忆库 ${row.bankName} M3 离线去重：` +
            `精确合并 ${dedupResult.exactMerged} 条，` +
            `近似合并 ${dedupResult.llmMerged} 条` +
            `${dedupResult.skipped ? '（候选不足，已跳过 LLM）' : ''}` +
            `${dedupResult.timedOut === true ? '（超时跳过）' : ''}`,
        );
      } catch (error) {
        this.logger.error(
          `记忆库 ${row.bankName} M3 离线去重失败（不阻断反思）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      // L5 一致性巡检：离线去重之后扫描矛盾对，只标记不裁决，120s 超时保护
      try {
        const scanResult = await this.contradictionService.scanBank(row.bankId);
        this.logger.log(
          `记忆库 ${row.bankName} L5 矛盾巡检：` +
            `候选池 ${scanResult.candidatePool} 对 → 送判定 ${scanResult.pairsPrescreened} 对 → ` +
            `新增矛盾对 ${scanResult.contradictionsFound}` +
            `${scanResult.skipped ? '（候选不足或均已入库，已跳过）' : ''}` +
            `${scanResult.timedOut === true ? '（超时跳过）' : ''}`,
        );
      } catch (error) {
        this.logger.error(
          `记忆库 ${row.bankName} L5 矛盾巡检失败（不阻断反思）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      // L1 闲置归档扫描（阶段 2）：candidate 卡超过 30 天无试验/使用事件自动归档
      try {
        const idleArchived = await this.skillLifecycleService.idleScanForBank(
          row.bankId,
        );
        if (idleArchived > 0) {
          this.logger.log(
            `记忆库 ${row.bankName} L1 闲置归档：${idleArchived} 张 candidate 卡`,
          );
        }
      } catch (error) {
        this.logger.error(
          `记忆库 ${row.bankName} L1 闲置归档扫描失败（不阻断反思）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      // T3 技能卡自动生成兜底（阶段 3）：事件触发可能因进程重启丢失，周任务补扫一次；
      // mode=off 时整条链路零行为（不扫描、不调 LLM、不写库）
      if (getSkillAutogenParams().mode !== 'off') {
        try {
          const autogenResult = await this.skillAutogenService.scanBank(
            row.bankId,
          );
          this.logger.log(
            `记忆库 ${row.bankName} 技能卡自动生成兜底扫描：` +
              `episode ${autogenResult.scanned} 条，新增候选 ${autogenResult.candidates} 个`,
          );
        } catch (error) {
          this.logger.warn(
            `记忆库 ${row.bankName} 技能卡自动生成兜底扫描失败（不阻断反思）`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }
      try {
        const refreshResult =
          await this.mentalModelRefreshService.refreshAllIncremental(
            row.bankId,
            WEEKLY_MIN_NEW_FOR_MODEL_REFRESH,
          );
        this.logger.log(
          `记忆库 ${row.bankName} 心智模型增量刷新：` +
            `刷新 ${refreshResult.refreshed} 个，跳过 ${refreshResult.skipped} 个`,
        );
      } catch (error) {
        this.logger.error(
          `记忆库 ${row.bankName} 心智模型刷新失败（不阻断反思）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      const weeklyNew = await this.countNewMemories(
        row.bankId,
        new Date(Date.now() - 7 * 86400000),
      );
      if (weeklyNew < WEEKLY_MIN_RECENT_FOR_REFLECT) {
        this.logger.log(
          `记忆库 ${row.bankName} 近一周新增 ${weeklyNew} 条记忆，` +
            `低于阈值 ${WEEKLY_MIN_RECENT_FOR_REFLECT}，跳过本周反思与推送`,
        );
        continue;
      }
      try {
        const req: ReflectReq = {
          bankId: row.bankId,
          query: WEEKLY_REFLECT_QUERY,
          writeBack: true,
        };
        const result: ReflectResult = await this.reflectService.reflect(
          req,
          '',
          false,
        );
        okCount += 1;
        if (row.creatorId) {
          await this.notifyService.sendSummary(
            [row.creatorId],
            `Beidou 周反思 · ${row.bankName}`,
            result.answer.slice(0, ANSWER_MAX_LENGTH),
          );
        }
        this.logger.log(
          `记忆库 ${row.bankName} 反思完成${row.creatorId ? '并已推送' : '（无创建者，未推送）'}`,
        );
      } catch (error) {
        this.logger.error(
          `记忆库 ${row.bankName} 反思失败`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    this.logger.log(`周期反思结束：成功 ${okCount}/${rows.length}`);
  }

  /** 巩固增量水位：该库最近一次巩固运行时间（从未运行为 null） */
  private async lastConsolidationAt(bankId: string): Promise<Date | null> {
    const rows = await this.db
      .select({ createdAt: consolidationRuns.createdAt })
      .from(consolidationRuns)
      .where(eq(consolidationRuns.bankId, bankId))
      .orderBy(desc(consolidationRuns.createdAt))
      .limit(1);
    return rows.length > 0 ? rows[0].createdAt : null;
  }

  /** 自给定时间后三网络新增记忆总数（纯 SQL 预计数，不耗 LLM） */
  private async countNewMemories(bankId: string, since: Date): Promise<number> {
    return countNetworkRows(this.db, bankId, since);
  }

  /** 测试残留清理：级联删除 [API_TEST] 前缀测试库，以及无智能体挂载且四网络全空的孤儿库 */
  private async cleanupTestLeftovers(): Promise<void> {
    try {
      const allBanks: { id: string; name: string }[] = await this.db
        .select({ id: banks.id, name: banks.name })
        .from(banks);
      if (allBanks.length === 0) return;
      const toCountMap = (rows: { bankId: string; c: number }[]): Map<string, number> => {
        const m = new Map<string, number>();
        for (const r of rows) m.set(r.bankId, r.c);
        return m;
      };
      const agentMap = toCountMap(
        await this.db.select({ bankId: agents.bankId, c: count() }).from(agents).groupBy(agents.bankId),
      );
      const factMap = toCountMap(
        await this.db.select({ bankId: worldFacts.bankId, c: count() }).from(worldFacts).groupBy(worldFacts.bankId),
      );
      const expMap = toCountMap(
        await this.db.select({ bankId: experiences.bankId, c: count() }).from(experiences).groupBy(experiences.bankId),
      );
      const obsMap = toCountMap(
        await this.db.select({ bankId: observations.bankId, c: count() }).from(observations).groupBy(observations.bankId),
      );
      const modelMap = toCountMap(
        await this.db.select({ bankId: mentalModels.bankId, c: count() }).from(mentalModels).groupBy(mentalModels.bankId),
      );
      const targets = allBanks.filter((b: { id: string; name: string }) => {
        if (b.name.startsWith('[API_TEST]')) return true;
        const memories =
          (factMap.get(b.id) ?? 0) +
          (expMap.get(b.id) ?? 0) +
          (obsMap.get(b.id) ?? 0) +
          (modelMap.get(b.id) ?? 0);
        return (agentMap.get(b.id) ?? 0) === 0 && memories === 0;
      });
      if (targets.length === 0) {
        this.logger.log('测试残留清理：无目标');
        return;
      }
      for (const t of targets) {
        await deleteBankCascade(this.db, t.id);
        this.logger.log(`测试残留清理：已级联删除记忆库 ${t.name}`);
      }
    } catch (error) {
      this.logger.error(
        '测试残留清理失败（不阻断周期反思）',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** TTL 保留清理：删除过期撤回存档与运行记录；审计行保留（幂等键与降级重试依赖），仅清空过期 detail。
   * 被存活观察 source_ids 引用的存档不删（v1.47.1）：否则观察证据链断裂成真悬空，
   * 不变量断言每周新增 FAIL（同技能来源保护先例：删除前查引用） */
  private async cleanupExpiredRecords(): Promise<void> {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400000);
    try {
      const auditCleared = await this.db
        .update(retainAudit)
        .set({ detail: null })
        .where(lt(retainAudit.createdAt, cutoff))
        .returning({ id: retainAudit.id });
      const referencedByObservation = sql`exists (
        select 1 from ${observations} o
        where o.source_ids @> jsonb_build_array(${invalidatedMemoryUnits.sourceId}::text)
      )`;
      const archivedDeleted = await this.db
        .delete(invalidatedMemoryUnits)
        .where(
          and(
            lt(invalidatedMemoryUnits.createdAt, cutoff),
            not(referencedByObservation),
          ),
        )
        .returning({ id: invalidatedMemoryUnits.id });
      const runsDeleted = await this.db
        .delete(consolidationRuns)
        .where(lt(consolidationRuns.createdAt, cutoff))
        .returning({ id: consolidationRuns.id });
      this.logger.log(
        `保留清理完成（${RETENTION_DAYS} 天）：审计清空 detail ${auditCleared.length} 条、` +
          `存档删除 ${archivedDeleted.length} 条、运行记录删除 ${runsDeleted.length} 条`,
      );
    } catch (error) {
      this.logger.error(
        '保留清理失败（不阻断周期反思）',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** 全局向量回填：补齐两次运行间新增记忆的 embedding，保证向量召回通道不失明 */
  /**
   * M5 外挂原文回收：只删「无存活引用 + 超过 TTL」的孤儿。
   * 失败只告警，不阻断周任务其余阶段（回收是纯卫生工作，不是业务链路）。
   */
  private async cleanupContentRefs(): Promise<void> {
    try {
      const result = await gcContentRefs(this.db);
      this.logger.log(
        `外挂原文回收：删除 ${result.deleted} 条（TTL ${result.ttlDays} 天，仅删无存活引用的孤儿）`,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `外挂原文回收失败（不影响其他阶段）：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async backfillEmbeddings(): Promise<void> {
    try {
      const tables = [
        'world_facts',
        'experiences',
        'observations',
      ] as const;
      for (const table of tables) {
        await this.embeddingHelper.backfillTable(table, EMBED_BACKFILL_BATCH);
      }
      this.logger.log(
        `向量回填完成（每表上限 ${EMBED_BACKFILL_BATCH} 条/次）`,
      );
    } catch (error) {
      this.logger.error(
        '向量回填失败（不阻断周期反思）',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}

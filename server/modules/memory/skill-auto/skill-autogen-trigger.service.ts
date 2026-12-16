/**
 * 技能卡自动生成触发器（对齐 consolidation-trigger 范式）：
 * - 触发点：T1 record_change（task_episodes INSERT）/ T2 retain 写入收口 / T3 周任务兜底；
 * - mode=off 时 maybeRun 立即返回，零 LLM、零写库（回滚开关，参数每次现读支持热改）；
 * - 同库在途 Map 去重（params.inflightTtlMs 保护窗，多实例竞态由候选唯一索引兜底）；
 * - 待处理 episode 数不足 minCluster 直接返回，不做 LLM；
 * - 全部失败只 warn，绝不影响调用方（episode 受理 / retain 写入）。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, count, eq, isNull } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { taskEpisodes } from '@server/database/schema';
import {
  getSkillAutogenParams,
  type SkillAutogenParams,
} from './skill-autogen.config';
import { SkillAutogenService } from './skill-autogen.service';

@Injectable()
export class SkillAutogenTriggerService {
  private readonly logger = new Logger(SkillAutogenTriggerService.name);
  private readonly inFlight = new Map<string, number>();

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly skillAutogenService: SkillAutogenService,
  ) {}

  /** 写入/入库收口后的旁路触发：同步返回，后台跑扫描，任何异常不外抛 */
  maybeRun(bankId: string): void {
    try {
      const params = getSkillAutogenParams();
      // 回滚承诺：mode=off 时零行为（不查库、不调 LLM、不写库）
      if (params.mode === 'off') return;
      if (bankId.length === 0) return;
      if (this.isInFlight(bankId, params)) return;
      this.inFlight.set(bankId, Date.now());
      void this.run(bankId, params).finally(() => {
        this.inFlight.delete(bankId);
      });
    } catch (error) {
      this.logger.warn(
        `技能卡自动生成触发失败（不影响调用方）bankId=${bankId}: ` +
          (error instanceof Error ? error.stack : String(error)),
      );
    }
  }

  private isInFlight(bankId: string, params: SkillAutogenParams): boolean {
    const startedAt = this.inFlight.get(bankId);
    if (startedAt === undefined) return false;
    return Date.now() - startedAt < params.inflightTtlMs;
  }

  private async run(
    bankId: string,
    params: SkillAutogenParams,
  ): Promise<void> {
    try {
      const pending = await this.countPendingEpisodes(bankId);
      if (pending < params.minCluster) return;
      const result = await this.skillAutogenService.scanBank(bankId);
      this.logger.log(
        `技能卡自动生成完成 bankId=${bankId} mode=${params.mode} ` +
          `待处理=${pending} 本次扫描=${result.scanned} 新增候选=${result.candidates}`,
      );
    } catch (error) {
      this.logger.warn(
        `技能卡自动生成失败（不影响记忆写入，周任务兜底）bankId=${bankId}: ` +
          (error instanceof Error ? error.stack : String(error)),
      );
    }
  }

  /** 待扫描 episode 数：未处理且未被准入拒收的行 */
  private async countPendingEpisodes(bankId: string): Promise<number> {
    const rows = await this.db
      .select({ c: count() })
      .from(taskEpisodes)
      .where(
        and(
          eq(taskEpisodes.bankId, bankId),
          isNull(taskEpisodes.processedAt),
          isNull(taskEpisodes.outcomeReason),
        ),
      );
    return Number(rows.length > 0 ? rows[0].c : 0);
  }
}

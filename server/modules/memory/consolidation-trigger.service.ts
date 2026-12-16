/**
 * v1.46.0 巩固事件驱动（对齐官方 submit_async_consolidation + dedupe_by_bank）：
 * retain 提取成功收口后调用 maybeRun——水位后新增达到阈值即后台增量巩固，
 * 同库在途去重（进程内 Map，多实例竞态由分诊幻觉校验与幂等合并兜底），
 * 失败只 warn 不影响记忆写入；周任务与手动触发保持原样作为兜底。
 * 环境变量 CONSOLIDATE_ON_RETAIN=false 可整体关闭（默认开启）。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { readIntEnv } from '@server/common/utils/env';
import { ConsolidationService } from './consolidation.service';
import { countNetworkRows } from './memory-primitives';

const DEFAULT_MIN_NEW = 3;
/** 在途保护窗：超过该时长视为挂死残留，允许再次触发（分诊 LLM 硬超时 120s） */
const INFLIGHT_TTL_MS = 10 * 60 * 1000;

@Injectable()
export class ConsolidationTriggerService {
  private readonly logger = new Logger(ConsolidationTriggerService.name);
  private readonly inFlight = new Map<string, number>();
  private readonly minNew: number = readIntEnv(
    'CONSOLIDATE_MIN_NEW',
    DEFAULT_MIN_NEW,
  );
  private readonly enabled: boolean =
    process.env.CONSOLIDATE_ON_RETAIN !== 'false';

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly consolidationService: ConsolidationService,
  ) {}

  /** 写入收口后的旁路触发：内部吞掉全部失败，绝不阻塞或影响 retain 结果 */
  maybeRun(bankId: string): void {
    if (!this.enabled) return;
    const startedAt = this.inFlight.get(bankId);
    if (
      startedAt !== undefined &&
      Date.now() - startedAt < INFLIGHT_TTL_MS
    ) {
      return;
    }
    this.inFlight.set(bankId, Date.now());
    void this.run(bankId).finally(() => {
      this.inFlight.delete(bankId);
    });
  }

  private async run(bankId: string): Promise<void> {
    try {
      const watermark: Date | null =
        await this.consolidationService.lastRunAt(bankId);
      const newCount: number =
        watermark === null
          ? await countNetworkRows(this.db, bankId)
          : await countNetworkRows(this.db, bankId, watermark);
      if (newCount < this.minNew) return;
      const result = await this.consolidationService.consolidate(
        bankId,
        undefined,
        { incremental: true },
      );
      this.logger.log(
        `事件驱动巩固完成 bankId=${bankId} 新增=${newCount} ` +
          `候选=${result.candidates} 合并=${result.merged} 撤回=${result.invalidated}`,
      );
    } catch (error) {
      this.logger.warn(
        `事件驱动巩固失败（不影响记忆写入，周任务兜底）bankId=${bankId}: ` +
          (error instanceof Error ? error.stack : String(error)),
      );
    }
  }
}

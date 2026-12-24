import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { asc, count, eq, isNull, max, sql } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import {
  consolidationRuns,
  retainAudit,
  taskEpisodes,
} from '@server/database/schema';
import { readBoolEnv, readIntEnv } from '@server/common/utils/env';
import {
  AUTOMATION_METADATA_KEY,
  BIND_ACTION_METADATA_KEY,
  type AutomationActionMetadata,
} from '../../automation.decorator';
import { isLocalRuntime } from '../../platform.types';
import {
  BankScanBackoff,
  SKILL_SCAN_SKIP_AFTER,
} from './local-bank-backoff';

type TriggerHandler = (event?: unknown) => Promise<void>;

const DEFAULT_DRAIN_INTERVAL_MS = 5_000;
const DEFAULT_RECLAIM_INTERVAL_MS = 30 * 60 * 1000;
const DEFAULT_SKILL_SCAN_INTERVAL_MS = 60 * 1000;
/** 排空批量：默认 5 条/轮，可用 LOCAL_DRAIN_BATCH 调大（整库导入后靠调大追上） */
const DEFAULT_DRAIN_BATCH = 5;
/** 积压日志最小间隔，避免每 5 秒刷屏 */
const BACKLOG_LOG_INTERVAL_MS = 60_000;
const SKILL_SCAN_BANKS = 5;
/** 候选库多取几倍：被退避跳过的库不能占掉名额 */
const SKILL_SCAN_CANDIDATE_FACTOR = 4;
const WEEKLY_CATCHUP_DELAY_MS = 2 * 60 * 1000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 自部署内置调度器：按 `@Automation` / `@BindTrigger` 写入的**同一批元数据键**
 * 发现任务方法（与平台 AutomationDiscoveryService 同源），然后用本进程
 * 定时器驱动。业务任务类本身零改动。
 *
 * 触发器 → 驱动方式：
 * | retain_async_drain   | 5s 轮询 processing 审计行，构造 record_change 事件 |
 * | retain_stale_reclaim | 30min 周期回收卡死提取行并重排空 |
 * | skill_autogen_drain   | 60s 轮询未处理 task_episodes，按库触发扫描 |
 * | weekly_reflect_beidou | 每周一 09:00（Asia/Shanghai） |
 *
 * 并发安全：`drainOne` 自带 processing→extracting 原子认领，重复触发不会二次提取。
 */
@Injectable()
export class LocalSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LocalSchedulerService.name);
  private readonly handlers = new Map<string, TriggerHandler>();
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly running = new Set<string>();
  private readonly scanBackoff = new BankScanBackoff();
  private lastBacklogLogAt = 0;

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly metadataScanner: MetadataScanner,
    private readonly reflector: Reflector,
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  onModuleInit(): void {
    if (!isLocalRuntime()) return;
    if (!readBoolEnv('LOCAL_SCHEDULER_ENABLED', true)) {
      this.logger.warn('LOCAL_SCHEDULER_ENABLED=false，内置调度器未启动');
      return;
    }
    this.discoverHandlers();
    if (this.handlers.size === 0) {
      this.logger.warn('未发现任何自动化任务，内置调度器空转');
      return;
    }
    this.startPolling();
    this.scheduleWeekly();
    void this.compensateMissedWeekly();
    this.logger.log(
      `内置调度器已启动，任务：${[...this.handlers.keys()].join(', ')}`,
    );
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.length = 0;
  }

  private discoverHandlers(): void {
    const wrappers = [
      ...this.discovery.getProviders(),
      ...this.discovery.getControllers(),
    ];
    for (const wrapper of wrappers) {
      const instance: unknown = wrapper.instance;
      if (typeof instance !== 'object' || instance === null) continue;
      const isAutomation: unknown = this.reflector.get(
        AUTOMATION_METADATA_KEY,
        instance.constructor,
      );
      if (isAutomation !== true) continue;

      const prototype = Object.getPrototypeOf(instance) as object;
      for (const methodName of this.metadataScanner.getAllMethodNames(
        prototype,
      )) {
        const method = (instance as Record<string, unknown>)[methodName];
        if (typeof method !== 'function') continue;
        const meta = this.reflector.get<AutomationActionMetadata>(
          BIND_ACTION_METADATA_KEY,
          method,
        );
        if (meta === undefined) continue;
        const bound = method as (...args: unknown[]) => Promise<void>;
        this.handlers.set(meta.trigger, (event?: unknown) =>
          bound.call(instance, event),
        );
      }
    }
  }

  private startPolling(): void {
    const drainMs: number = readIntEnv(
      'LOCAL_DRAIN_INTERVAL_MS',
      DEFAULT_DRAIN_INTERVAL_MS,
    );
    const reclaimMs: number = readIntEnv(
      'LOCAL_RECLAIM_INTERVAL_MS',
      DEFAULT_RECLAIM_INTERVAL_MS,
    );
    const skillMs: number = readIntEnv(
      'LOCAL_SKILL_SCAN_INTERVAL_MS',
      DEFAULT_SKILL_SCAN_INTERVAL_MS,
    );
    this.scheduleInterval('retain_async_drain', drainMs, () =>
      this.drainRetainQueue(),
    );
    this.scheduleInterval('retain_stale_reclaim', reclaimMs, async () => {
      await this.invoke('retain_stale_reclaim');
    });
    this.scheduleInterval('skill_autogen_drain', skillMs, () =>
      this.scanEpisodes(),
    );
  }

  private scheduleWeekly(): void {
    const arm = (): void => {
      const delay: number = msUntilNextMondayNine();
      const timer = setTimeout(() => {
        void this.runExclusive('weekly_reflect_beidou', async () => {
          await this.invoke('weekly_reflect_beidou');
        }).finally(() => arm());
      }, delay);
      timer.unref();
      this.timers.push(timer);
    };
    arm();
  }

  private scheduleInterval(
    trigger: string,
    intervalMs: number,
    task: () => Promise<void>,
  ): void {
    const timer = setInterval(() => {
      void this.runExclusive(trigger, task);
    }, intervalMs);
    timer.unref();
    this.timers.push(timer);
  }

  private async runExclusive(
    name: string,
    task: () => Promise<void>,
  ): Promise<void> {
    if (this.running.has(name)) return;
    this.running.add(name);
    try {
      await task();
    } catch (error) {
      this.logger.error(
        `定时任务 ${name} 执行失败：${
          error instanceof Error ? error.stack : String(error)
        }`,
      );
    } finally {
      this.running.delete(name);
    }
  }

  private async invoke(trigger: string, event?: unknown): Promise<void> {
    const handler: TriggerHandler | undefined = this.handlers.get(trigger);
    if (handler === undefined) return;
    await handler(event);
  }

  private async drainRetainQueue(): Promise<void> {
    const handler: TriggerHandler | undefined =
      this.handlers.get('retain_async_drain');
    if (handler === undefined) return;
    const batch: number = readIntEnv(
      'LOCAL_DRAIN_BATCH',
      DEFAULT_DRAIN_BATCH,
    );
    const rows: { id: string }[] = await this.db
      .select({ id: retainAudit.id })
      .from(retainAudit)
      .where(eq(retainAudit.status, 'processing'))
      .orderBy(asc(retainAudit.createdAt))
      .limit(batch);
    for (const row of rows) {
      await handler({
        content: {
          input: JSON.stringify({
            table: 'retain_audit',
            type: 'INSERT',
            after: { id: row.id },
          }),
        },
      });
    }
    await this.logBacklog(batch);
  }

  /**
   * 积压可见性：单轮批量固定时，整库导入后 processing 会持续堆高但日志看不到。
   * 每分钟最多打一次，且只在超过一批时告警。
   */
  private async logBacklog(batch: number): Promise<void> {
    const rows: { value: number }[] = await this.db
      .select({ value: count() })
      .from(retainAudit)
      .where(eq(retainAudit.status, 'processing'));
    const backlog: number = Number(rows[0]?.value ?? 0);
    const now: number = Date.now();
    if (now - this.lastBacklogLogAt < BACKLOG_LOG_INTERVAL_MS) return;
    this.lastBacklogLogAt = now;
    if (backlog <= batch) return;
    this.logger.warn(
      `retain 队列积压 ${backlog} 条（每轮排空 ${batch} 条）：` +
        '可用 LOCAL_DRAIN_BATCH 调大批量',
    );
  }

  /**
   * 技能扫描：按「库内最老未处理轨迹」排序取候选，而不是无排序的 distinct。
   *
   * 无排序时 PG 返回顺序不稳定，某个库可能连续多轮占同一名额；加上失败退避后
   * 恒失败的库会先被冷却跳过，其它库才能轮到（P1-7）。
   */
  private async scanEpisodes(): Promise<void> {
    const handler: TriggerHandler | undefined =
      this.handlers.get('skill_autogen_drain');
    if (handler === undefined) return;
    const candidateLimit: number = SKILL_SCAN_BANKS * SKILL_SCAN_CANDIDATE_FACTOR;
    const rows: { bankId: string }[] = await this.db
      .select({ bankId: taskEpisodes.bankId })
      .from(taskEpisodes)
      .where(isNull(taskEpisodes.processedAt))
      .groupBy(taskEpisodes.bankId)
      .orderBy(sql`min(${taskEpisodes.createdAt}) asc`)
      .limit(candidateLimit);
    const now: number = Date.now();
    const targets: string[] = [];
    for (const row of rows) {
      if (this.scanBackoff.shouldSkip(row.bankId, now)) continue;
      targets.push(row.bankId);
      if (targets.length >= SKILL_SCAN_BANKS) break;
    }
    for (const bankId of targets) {
      try {
        await handler({
          content: {
            input: JSON.stringify({
              table: 'task_episodes',
              type: 'INSERT',
              after: { bank_id: bankId },
            }),
          },
        });
        this.scanBackoff.recordSuccess(bankId);
      } catch (error) {
        const state = this.scanBackoff.recordFailure(bankId, error);
        const reason: string =
          error instanceof Error ? error.stack : String(error);
        if (state.failures >= SKILL_SCAN_SKIP_AFTER) {
          this.logger.error(
            `技能扫描库连续失败 ${state.failures} 次，暂停该库（其余库继续）：` +
              `bankId=${bankId} lastError=${state.lastError}\n${reason}`,
          );
        } else {
          this.logger.warn(
            `技能扫描库失败（第 ${state.failures} 次，冷却 ${
              Math.round((state.skipUntil - now) / 1000)
            }s）：bankId=${bankId} ${state.lastError}`,
          );
        }
      }
    }
  }

  /**
   * 周任务补偿：容器用 `restart: unless-stopped`，进程重启跨过「周一 09:00」
   * 这一瞬间就丢一周的反思/巩固。启动时检查库内最近一次巩固时间，超过 7 天则补跑。
   *
   * 幂等性：周任务是「清理（幂等）+ 按水位增量巩固 + 离线去重（精确哈希幂等、
   * LLM 合并有上限）+ 矛盾巡检（无序对唯一索引幂等）+ 心智模型版本化刷新」。
   * 重复执行只多跑一次增量，不会重复写入同一批事实；reflect 写回可能多一条
   * 观察记录（与手动触发的语义相同），可接受。
   *
   * 无任何巩固记录时视为新部署，不补偿（否则每次首次启动都会多跑一轮）。
   */
  private async compensateMissedWeekly(): Promise<void> {
    if (this.handlers.get('weekly_reflect_beidou') === undefined) return;
    const rows: { last: unknown }[] = await this.db
      .select({ last: max(consolidationRuns.createdAt) })
      .from(consolidationRuns);
    const raw: unknown = rows[0]?.last ?? null;
    if (raw === null) {
      this.logger.log('周任务补偿检查：无历史巩固记录（新部署），跳过');
      return;
    }
    const lastMs: number =
      raw instanceof Date ? raw.getTime() : new Date(String(raw)).getTime();
    if (!Number.isFinite(lastMs)) return;
    const gap: number = Date.now() - lastMs;
    if (gap <= WEEK_MS) return;
    this.logger.warn(
      `周任务补偿：最近一次巩固在 ${Math.floor(gap / 86_400_000)} 天前，` +
        '启动后 2 分钟补跑一次',
    );
    const timer = setTimeout(() => {
      void this.runExclusive('weekly_reflect_beidou', async () => {
        await this.invoke('weekly_reflect_beidou');
      });
    }, WEEKLY_CATCHUP_DELAY_MS);
    timer.unref();
    this.timers.push(timer);
  }
}

/** 距下一个「周一 09:00 Asia/Shanghai」的毫秒数（上海无夏令时，固定 UTC+8） */
export function msUntilNextMondayNine(now: number = Date.now()): number {
  const local: Date = new Date(now + SHANGHAI_OFFSET_MS);
  const dayOfWeek: number = local.getUTCDay();
  let addDays: number = (1 - dayOfWeek + 7) % 7;
  let target: number =
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + addDays,
      9,
      0,
      0,
      0,
    ) - SHANGHAI_OFFSET_MS;
  if (target <= now) {
    addDays += 7;
    target =
      Date.UTC(
        local.getUTCFullYear(),
        local.getUTCMonth(),
        local.getUTCDate() + addDays,
        9,
        0,
        0,
        0,
      ) - SHANGHAI_OFFSET_MS;
  }
  return target - now;
}

/** 供运维脚本/单测使用：常量导出避免魔法数字散落 */
export const LOCAL_SCHEDULER_INTERVALS = {
  drain: DEFAULT_DRAIN_INTERVAL_MS,
  reclaim: DEFAULT_RECLAIM_INTERVAL_MS,
  skillScan: DEFAULT_SKILL_SCAN_INTERVAL_MS,
  weekMs: WEEK_MS,
} as const;

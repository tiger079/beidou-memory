import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { pgSqlStateOf } from '@server/common/utils/pg-errors';
import { EmbeddingHelperService } from '@server/modules/ai-providers/embedding-helper.service';
import { SetupHealthService } from '../setup-health.service';
import {
  SETUP_ACTION_META,
  type SetupCheckId,
  type SetupFixAction,
  type SetupFixError,
  type SetupFixGroupSnapshot,
  type SetupFixJob,
  type SetupFixStep,
} from '../setup.types';
import {
  MIGRATE_RETRY_PORT,
  runFixAction,
  type ActionContext,
  type EmbeddingBackfillPort,
  type MigrationRetryPort,
} from './setup-fix.actions';
import { SetupActionError } from './setup-fix.error';
import { computeImproved, SetupFixJobStore } from './setup-fix.jobs';
import { FIX_DB_PORT, type FixDbPort } from './setup-fix.runner';

const logger = new Logger('SetupFix');

export const DEFAULT_JOB_LIST_LIMIT = 10;
export const MAX_JOB_LIST_LIMIT = 20;

/**
 * 沿 cause 链取最底层文案：Drizzle 把 driver 错误包成 `Failed query: ...`，
 * 真实原因（如 must be owner of relation）只存在于 cause 里，直接展示外层会让运维无从下手。
 */
export function rootCauseMessage(error: unknown): string {
  const seen = new Set<unknown>();
  let current: unknown = error;
  let message: string = error instanceof Error ? error.message : String(error);
  while (
    typeof current === 'object' &&
    current !== null &&
    !seen.has(current)
  ) {
    seen.add(current);
    const inner: unknown = (current as { message?: unknown }).message;
    if (typeof inner === 'string' && inner.length > 0) message = inner;
    current = (current as { cause?: unknown }).cause;
  }
  return message;
}

/** 错误归一：已知动作错误保留 code/hint，未知错误如实抛原文并给出可执行提示 */
export function normalizeFixError(
  error: unknown,
  action: SetupFixAction,
): SetupFixError {
  if (error instanceof SetupActionError) {
    return { code: error.code, message: error.message, hint: error.hint };
  }
  const message: string = rootCauseMessage(error);
  const sqlState: string | undefined = pgSqlStateOf(error);
  const transactional: boolean =
    sqlState === '25001' || /inside a transaction block/iu.test(message);
  const lacksDdl: boolean =
    sqlState === '42501' || /must be owner|permission denied/iu.test(message);
  let hint: string | null = null;
  if (transactional) {
    hint =
      'CONCURRENTLY 语句落在了事务块里（SQLSTATE 25001）：这是执行器缺陷（execution 必须为 concurrent），请连同 jobId 反馈';
  } else if (lacksDdl) {
    hint =
      '当前数据库角色没有该对象的 DDL 权限（SQLSTATE 42501）：修复动作要求连接角色是表所有者——' +
      '自部署 compose 的 POSTGRES_USER 默认就是库主，可直接跑；若用只读/业务账号连库，请改用库主账号或 DBA 手工执行。' +
      '托管平台的库不接受应用侧 DDL，本页只在自部署形态可用';
  }
  return {
    code: 'fix_failed',
    message: `${action} 执行失败：${message}`,
    hint,
  };
}

function statusMap(
  snapshots: SetupFixGroupSnapshot[],
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const snapshot of snapshots) map[snapshot.id] = snapshot.status;
  return map;
}

/**
 * 修复引擎编排（自部署专属，v1.58.0）。
 *
 * 一次修复 = 一个异步任务：`start()` 只取 before 快照并返回任务态，
 * 动作在后台跑（建索引/回填分钟级，不能占着 HTTP 连接）。
 *
 * 三条由验证方钉死的行为：
 * 1. CONCURRENTLY 在事务外执行（见 `setup-fix.runner.ts`，本层不做 SQL）；
 * 2. 动作结束**无论成败**都自动复检关联组，`before / after / durationMs / result(steps+note)` 落任务态；
 * 3. 每个任务态变化打**一行 JSON** 结构化日志（`event` 前缀 `setup.fix.`）。
 */
/** health 只用到快照能力；收窄成端口后就能在本地用假实现还原并发时序 */
export interface HealthSnapshotPort {
  snapshotGroups(ids: readonly SetupCheckId[]): Promise<SetupFixGroupSnapshot[]>;
}

@Injectable()
export class SetupFixService {
  private readonly store = new SetupFixJobStore();

  constructor(
    @Inject(FIX_DB_PORT) private readonly db: FixDbPort,
    @Inject(SetupHealthService) private readonly health: HealthSnapshotPort,
    @Inject(EmbeddingHelperService)
    private readonly embedding: EmbeddingBackfillPort,
    @Inject(MIGRATE_RETRY_PORT) private readonly migrations: MigrationRetryPort,
  ) {}

  async start(action: SetupFixAction): Promise<SetupFixJob> {
    const relatedChecks: SetupCheckId[] = SETUP_ACTION_META[action].relatedChecks;
    const job: SetupFixJob = {
      jobId: randomUUID(),
      action,
      phase: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: null,
      before: [],
      after: null,
      improved: null,
      steps: [],
      error: null,
      note: null,
    };

    // ① 占位登记与闸门检查同步完成（claim 内部无 await）。
    //    旧实现先 active() 检查、再 await 取 before 快照、最后才 activate()：
    //    那段 await 期间并发请求看到 active() === null 直接放行，
    //    实测 4 个并发请求拿到 4 个 jobId 同时跑。
    const occupied: SetupFixJob | null = this.store.claim(job);
    if (occupied !== null) {
      throw new ConflictException({
        code: 'fix_in_progress',
        // 前端拿这个 id 直接接管轮询；只在文案里给 id 会让页面只能正则猜
        jobId: occupied.jobId,
        runningAction: occupied.action,
        message:
          `已有修复任务在跑：${occupied.action}（jobId ${occupied.jobId}，开始于 ${occupied.startedAt}）。` +
          '并发执行会争 maintenance_work_mem 与表锁，等它结束后再触发',
      });
    }

    try {
      // ② 占位之后才取 before 快照；这期间后续请求会被 claim 挡住
      job.before = await this.health.snapshotGroups(relatedChecks);
    } catch (error) {
      // 启动失败必须把占位整个拿走：否则库里躺一个永远 running 的假任务，闸门死锁
      this.store.remove(job.jobId);
      throw error;
    }

    void this.execute(job, relatedChecks);
    return job;
  }

  get(jobId: string): SetupFixJob {
    const job: SetupFixJob | undefined = this.store.get(jobId);
    if (job === undefined) {
      throw new NotFoundException({
        code: 'job_not_found',
        message: `任务 ${jobId} 不存在或已过期（任务态保留 ${Math.round(
          this.store.ttlMsValue / 60000,
        )} 分钟）`,
      });
    }
    return job;
  }

  list(limit: number): SetupFixJob[] {
    return this.store.list(limit);
  }

  active(): SetupFixJob | null {
    return this.store.active();
  }

  private async execute(
    job: SetupFixJob,
    relatedChecks: SetupCheckId[],
  ): Promise<void> {
    const startedAt: number = Date.now();
    this.logJson('start', job, { before: statusMap(job.before) });

    const ctx: ActionContext = {
      db: this.db,
      embedding: this.embedding,
      migrations: this.migrations,
      onStep: (step: SetupFixStep): void => {
        job.steps.push(step);
        this.logJson('step', job, step as unknown as Record<string, unknown>);
      },
    };

    try {
      const outcome = await runFixAction(job.action, ctx);
      job.note = outcome.note;
      job.phase = 'succeeded';
    } catch (error) {
      job.error = normalizeFixError(error, job.action);
      job.phase = 'failed';
    }

    // 失败也复检：页面要看到「失败后现在什么状态」（可能留下无效索引，比之前更差）
    try {
      job.after = await this.health.snapshotGroups(relatedChecks);
      job.improved = computeImproved(job.before, job.after);
    } catch (error) {
      const message: string = error instanceof Error ? error.message : String(error);
      job.note = `${job.note ?? ''}${job.note === null ? '' : '；'}复检失败：${message}`;
    }

    job.finishedAt = new Date().toISOString();
    job.durationMs = Date.now() - startedAt;
    this.store.release(job.jobId);
    this.store.touch(job.jobId);
    this.logJson(job.phase === 'succeeded' ? 'succeed' : 'fail', job, {
      after: job.after === null ? null : statusMap(job.after),
      improved: job.improved,
      steps: job.steps.length,
      error: job.error?.code ?? null,
    });
  }

  private logJson(
    stage: string,
    job: SetupFixJob,
    extra: Record<string, unknown>,
  ): void {
    logger.log(
      JSON.stringify({
        event: `setup.fix.${stage}`,
        at: new Date().toISOString(),
        jobId: job.jobId,
        action: job.action,
        phase: job.phase,
        durationMs: job.durationMs,
        ...extra,
      }),
    );
  }
}

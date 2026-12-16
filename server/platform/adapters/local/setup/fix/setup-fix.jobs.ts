import { readIntEnv } from '@server/common/utils/env';
import type {
  SetupFixGroupSnapshot,
  SetupFixJob,
} from '../setup.types';

/**
 * 修复任务态存储（v1.58.0，内存态）。
 *
 * 为什么是内存：自部署是单容器单实例，任务态只是「一次维护操作的审计窗口」，
 * 不需要跨实例共享；落库会引入一张只有运维会看的表。**代价**：容器重启后
 * 任务态丢失（内存态 30 分钟 TTL 也到期），但动作本身已在数据库侧生效，
 * 重跑体检即可看到真实状态——这也是页面必须显示 `before/after` 快照而不是
 * 「上次修成功」的原因。
 *
 * 并发：同一时刻只允许一个修复任务（`activeJobId`）。两个建索引任务并行会
 * 争 maintenance_work_mem 与锁，且取消其中一个的能力我们并没有。
 */

export const JOB_TTL_ENV = 'SETUP_FIX_JOB_TTL_MS';
export const DEFAULT_JOB_TTL_MS = 30 * 60 * 1000;
export const MAX_JOBS_ENV = 'SETUP_FIX_MAX_JOBS';
export const DEFAULT_MAX_JOBS = 20;

interface StoredJob {
  job: SetupFixJob;
  expiresAt: number;
}

export interface JobStoreOptions {
  ttlMs?: number;
  maxJobs?: number;
  now?: () => number;
}

export class SetupFixJobStore {
  private readonly entries = new Map<string, StoredJob>();
  private readonly ttlMs: number;
  private readonly maxJobs: number;
  private readonly now: () => number;
  private activeJobId: string | null = null;

  constructor(options: JobStoreOptions = {}) {
    this.ttlMs =
      options.ttlMs ??
      readIntEnv(JOB_TTL_ENV, DEFAULT_JOB_TTL_MS, true);
    this.maxJobs =
      options.maxJobs ?? readIntEnv(MAX_JOBS_ENV, DEFAULT_MAX_JOBS, true);
    this.now = options.now ?? ((): number => Date.now());
  }

  /** 任务态保留时长（供 404 文案回显，避免写成硬编码常量） */
  get ttlMsValue(): number {
    return this.ttlMs;
  }

  add(job: SetupFixJob): void {
    this.prune();
    this.entries.set(job.jobId, {
      job,
      expiresAt: this.now() + this.ttlMs,
    });
    this.trim();
  }

  /**
   * 同步占位（v1.58.1）：**检查与登记必须没有任何 await**。
   *
   * 旧实现是「`active()` 检查 → `await` 取 before 快照 → 才 `activate()`」，
   * 那段 await（多次 DB 查询）期间事件循环会把控制权交给下一个请求，
   * 它看到 `active()` 仍是 null 就放行了——实测 4 个并发请求拿到 4 个不同 jobId 同时跑，
   * 两个 `CREATE INDEX CONCURRENTLY` 并行会争 `maintenance_work_mem` 并留下 INVALID 索引。
   *
   * 返回 `null` = 占位成功；返回已有任务 = 已有 running 任务，调用方回 409。
   * 本方法内不得出现 await/异步调用，否则漏口会重现。
   */
  claim(job: SetupFixJob): SetupFixJob | null {
    this.prune();
    const running: SetupFixJob | null = this.active();
    if (running !== null) return running;
    this.entries.set(job.jobId, {
      job,
      expiresAt: this.now() + this.ttlMs,
    });
    this.activeJobId = job.jobId;
    this.trim();
    return null;
  }

  /** 终态时刷新 TTL：保留窗口从「结束时刻」算，而不是从入队算 */
  touch(jobId: string): void {
    const entry: StoredJob | undefined = this.entries.get(jobId);
    if (entry === undefined) return;
    entry.expiresAt = this.now() + this.ttlMs;
  }

  /** 启动失败（如 before 快照抛错）时把占位条目整个移除，不留假的 running 任务 */
  remove(jobId: string): void {
    this.entries.delete(jobId);
    if (this.activeJobId === jobId) this.activeJobId = null;
  }

  get(jobId: string): SetupFixJob | undefined {
    this.prune();
    return this.entries.get(jobId)?.job;
  }

  list(limit: number): SetupFixJob[] {
    this.prune();
    return [...this.entries.values()]
      .map((entry) => entry.job)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
      .slice(0, Math.max(0, limit));
  }

  active(): SetupFixJob | null {
    if (this.activeJobId === null) return null;
    const found: SetupFixJob | undefined = this.entries.get(
      this.activeJobId,
    )?.job;
    if (found === undefined || found.phase !== 'running') {
      this.activeJobId = null;
      return null;
    }
    return found;
  }

  release(jobId: string): void {
    if (this.activeJobId === jobId) this.activeJobId = null;
  }

  /** 清空（单测用；运行期靠 TTL 自然过期） */
  clear(): void {
    this.entries.clear();
    this.activeJobId = null;
  }

  /**
   * 过期清理：**跳过仍在 running 的条目**。
   * TTL 只是「历史任务可见窗口」，不是看门狗；长任务（2 万行建索引 ≈ 9 分钟）
   * 若被 TTL 清掉，`active()` 会因条目消失而返回 null，并发闸门就白设了。
   */
  private prune(): void {
    const now: number = this.now();
    for (const [jobId, entry] of this.entries) {
      if (entry.job.phase === 'running') continue;
      if (entry.expiresAt <= now) this.entries.delete(jobId);
    }
  }

  /** 超上限裁旧：running 条目（及其占位）不得被裁，否则等于释放锁 */
  private trim(): void {
    if (this.entries.size <= this.maxJobs) return;
    const sorted = [...this.entries.entries()]
      .filter(([, entry]) => entry.job.phase !== 'running')
      .sort((left, right) =>
        left[1].job.startedAt.localeCompare(right[1].job.startedAt),
      );
    const overflow: number = this.entries.size - this.maxJobs;
    for (let index = 0; index < overflow; index += 1) {
      const oldest = sorted[index];
      if (oldest === undefined) break;
      this.entries.delete(oldest[0]);
    }
  }
}

/** `fail` 最重、`ok` 最轻；用于判断「关联组是否真的变好了」 */
const STATUS_RANK: Record<string, number> = {
  fail: 0,
  warn: 1,
  unknown: 2,
  ok: 3,
};

/**
 * 修复效果判定：after 无 fail，且至少一组比 before 更好。
 * 只比状态不比文案——文案可能因为「数据量不足」这类正常原因变化，不代表修好了。
 */
export function computeImproved(
  before: SetupFixGroupSnapshot[],
  after: SetupFixGroupSnapshot[],
): boolean {
  if (after.some((group) => group.status === 'fail')) return false;
  const beforeById = new Map(before.map((group) => [group.id, group.status]));
  return after.some((group) => {
    const previous: string | undefined = beforeById.get(group.id);
    if (previous === undefined) return false;
    return STATUS_RANK[group.status] > (STATUS_RANK[previous] ?? 0);
  });
}

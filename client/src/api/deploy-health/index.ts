import { axiosForBackend } from '@client/src/platform/http';
import { logger } from '@client/src/platform/logger';
import type {
  SetupFixJob,
  SetupHealthAvailability,
  SetupHealthResult,
} from './types';

/**
 * 显式超时（不用 axios 默认）。
 *
 * 体检要跑 EXPLAIN ANALYZE（服务端 
 * `SETUP_EXPLAIN_TIMEOUT_MS` 缺省 5s 封顶）与一次真实模型探测，首屏可能十几秒；
 * 修复任务本身是异步的（轮询），但建索引在 2 万行库上实测 9 分钟，
 * 所以轮询请求给足预算、**不要按 30s 设**。
 */
// 模型连通组串行三探（models/chat/embed），每探 30s + 失败重试一次 → 最坏 ≈ 180s
const HEALTH_TIMEOUT_MS = 240_000;
const FIX_START_TIMEOUT_MS = 60_000;
const FIX_POLL_TIMEOUT_MS = 60_000;
const FIX_LIST_TIMEOUT_MS = 30_000;

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const response = (error as { response?: { status?: unknown } }).response;
  return typeof response?.status === 'number' ? response.status : undefined;
}

/**
 * 形状守卫：托管形态下 `/api/setup/health` 可能被兜底路由接走并回 200 HTML，
 * 只看 404 会把 HTML 当体检结果（`groups.map` 直接炸页面）。
 */
function isHealthResult(value: unknown): value is SetupHealthResult {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<SetupHealthResult>;
  return (
    Array.isArray(candidate.groups) &&
    typeof candidate.summary === 'object' &&
    candidate.summary !== null &&
    typeof candidate.generatedAt === 'string'
  );
}

function requireFixJob(value: unknown): SetupFixJob {
  if (typeof value !== 'object' || value === null) {
    throw new Error('修复任务响应不是对象');
  }
  const candidate = value as Partial<SetupFixJob>;
  if (
    typeof candidate.jobId !== 'string' ||
    typeof candidate.phase !== 'string' ||
    !Array.isArray(candidate.before)
  ) {
    throw new Error('修复任务响应缺少 jobId / phase / before');
  }
  return candidate as SetupFixJob;
}

/**
 * 部署体检。托管形态下 `/api/setup/health` 不存在（模块只在本地根注册），
 * 404 视为「本形态无此功能」，不当错误上报。
 */
export async function getSetupHealth(): Promise<SetupHealthAvailability> {
  try {
    const res = await axiosForBackend({
      url: '/api/setup/health',
      method: 'GET',
      timeout: HEALTH_TIMEOUT_MS,
    });
    if (!isHealthResult(res.data)) return { available: false };
    return { available: true, data: res.data };
  } catch (error) {
    if (statusOf(error) === 404) return { available: false };
    logger.error('部署体检请求失败', error);
    throw error;
  }
}

/**
 * 启动修复动作。破坏性动作由服务端要求 `confirm === action`，未带返回 400
 * `confirm_required`；已有任务在跑返回 409 `fix_in_progress`。
 * 成功返回 `phase: "running"` 的任务态，带修复前快照。
 */
export async function startSetupFix(
  action: string,
  confirm?: string,
): Promise<SetupFixJob> {
  const body: { action: string; confirm?: string } = { action };
  if (confirm !== undefined) body.confirm = confirm;
  try {
      const res = await axiosForBackend({
        url: '/api/setup/fix',
        method: 'POST',
        data: body,
        timeout: FIX_START_TIMEOUT_MS,
      });
    const job: SetupFixJob = requireFixJob(res.data);
    return job;
  } catch (error) {
    logger.error('修复动作启动失败', error);
    throw error;
  }
}

/**
 * 查询修复任务态。404 表示任务已过期（30 分钟 TTL），
 * 与 `getSetupHealth` 的 404（托管形态）语义不同，故不在此吞掉。
 */
export async function getSetupFixJob(jobId: string): Promise<SetupFixJob> {
  const res = await axiosForBackend({
    url: `/api/setup/fix/${encodeURIComponent(jobId)}`,
    method: 'GET',
    timeout: FIX_POLL_TIMEOUT_MS,
  });
  const job: SetupFixJob = requireFixJob(res.data);
  return job;
}

/** 最近修复任务（按 startedAt 倒序，最多 20 条）。 */
export async function getSetupFixJobs(limit = 10): Promise<SetupFixJob[]> {
  const res = await axiosForBackend({
    url: '/api/setup/fix',
    method: 'GET',
    params: { limit },
    timeout: FIX_LIST_TIMEOUT_MS,
  });
  const data: { jobs: SetupFixJob[] } = res.data;
  return Array.isArray(data.jobs) ? data.jobs.map(requireFixJob) : [];
}

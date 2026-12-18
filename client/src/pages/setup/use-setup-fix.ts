import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import i18n from '@client/src/i18n';
import {
  getSetupFixJob,
  getSetupFixJobs,
  startSetupFix,
} from '@client/src/api/deploy-health';
import type { SetupFixJob } from '@client/src/api/deploy-health/types';

export interface StartSetupFixVariables {
  action: string;
  confirm?: string;
}

/**
 * 运行中的任务每 2.5s 拉一次（要求 2–3s 区间内）。
 * 轮询**不设总时长上限**：2 万行库上 `CREATE INDEX CONCURRENTLY` 实测 9 分钟，
 * 只按 `phase` 停轮询，按时长停会把还在跑的任务误判成卡死。
 */
const RUNNING_POLL_MS = 2500;

function requireJobId(jobId: string | null): string {
  if (jobId === null) throw new Error(i18n.t('system:setupHealth.job.missingJobId'));
  return jobId;
}

/** 启动修复动作。写操作不重试（平台默认会重发一次，造成重复提交）。 */
export const useStartSetupFix = () => {
  const queryClient = useQueryClient();
  return useMutation<SetupFixJob, unknown, StartSetupFixVariables>({
    mutationFn: (variables: StartSetupFixVariables) =>
      startSetupFix(variables.action, variables.confirm),
    retry: false,
    onSuccess: () => {
      // 修完体检数字要变：沿用 use-setup-health 的 queryKey 前缀
      void queryClient.invalidateQueries({ queryKey: ['setup', 'health'] });
    },
  });
};

export const useSetupFixJob = (jobId: string | null) =>
  useQuery<SetupFixJob>({
    queryKey: ['setup', 'fix-job', jobId],
    queryFn: () => getSetupFixJob(requireJobId(jobId)),
    enabled: jobId !== null,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.phase === 'running' ? RUNNING_POLL_MS : false,
  });

export const useSetupFixJobs = (enabled = true) =>
  useQuery<SetupFixJob[]>({
    queryKey: ['setup', 'fix-jobs'],
    queryFn: () => getSetupFixJobs(10),
    retry: false,
    staleTime: 0,
    // 托管形态没有 /api/setup/*：不要为它白打一轮 404
    enabled,
  });

/**
 * 409 `fix_in_progress` 时接管已有任务：不猜 id，直接问服务端「现在谁在跑」。
 * 服务端 409 body 已带 jobId，但任务可能刚好在这个间隙结束——两条路都走一遍。
 */
export async function resolveRunningFixJob(
  jobIdFromError: string | null,
): Promise<SetupFixJob | null> {
  if (jobIdFromError !== null) {
    try {
      const job: SetupFixJob = await getSetupFixJob(jobIdFromError);
      if (job.phase === 'running') return job;
      return null;
    } catch {
      // 任务已过期（30 分钟 TTL）或刚结束：继续问列表
    }
  }
  const jobs: SetupFixJob[] = await getSetupFixJobs(10);
  return jobs.find((job: SetupFixJob) => job.phase === 'running') ?? null;
}

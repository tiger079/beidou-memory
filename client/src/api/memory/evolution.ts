import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type {
  EvolutionAblationReport,
  EvolutionRegisterReq,
  EvolutionTrialListResult,
  EvolutionTrialView,
} from '@shared/api.interface';

export async function listEvolutionTrials(params: {
  bankId: string;
  status?: string;
  page: number;
  pageSize: number;
}): Promise<EvolutionTrialListResult> {
  const res = await axiosForBackend.get('/api/memory/evolution/trials', {
    params: {
      bankId: params.bankId,
      status: params.status ?? '',
      page: params.page,
      pageSize: params.pageSize,
    },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function getEvolutionTrial(
  bankId: string,
  id: string,
): Promise<EvolutionTrialView> {
  const res = await axiosForBackend.get(
    `/api/memory/evolution/trials/${encodeURIComponent(id)}`,
    { params: { bankId }, timeout: 30000 },
  );
  assertNotForbidden(res);
  return res.data;
}

export async function registerEvolutionTrial(
  req: EvolutionRegisterReq,
): Promise<EvolutionTrialView> {
  const res = await axiosForBackend.post('/api/memory/evolution/trials', req, {
    timeout: 60000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function evaluateEvolutionTrial(
  bankId: string,
  id: string,
): Promise<EvolutionTrialView> {
  const res = await axiosForBackend.post(
    `/api/memory/evolution/trials/${encodeURIComponent(id)}/evaluate`,
    { bankId },
    { timeout: 60000 },
  );
  assertNotForbidden(res);
  return res.data;
}

export async function rollbackEvolutionTrial(
  bankId: string,
  id: string,
  reason?: string,
): Promise<EvolutionTrialView> {
  const res = await axiosForBackend.post(
    `/api/memory/evolution/trials/${encodeURIComponent(id)}/rollback`,
    { bankId, reason },
    { timeout: 60000 },
  );
  assertNotForbidden(res);
  return res.data;
}

export async function getEvolutionAblation(
  bankId: string,
): Promise<EvolutionAblationReport> {
  const res = await axiosForBackend.get('/api/memory/evolution/ablation', {
    params: { bankId },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type {
  PageResult,
  SkillCandidateDecideResult,
  SkillCandidateView,
} from '@shared/api.interface';

export async function listSkillCandidates(
  bankId: string,
  status: string | undefined,
  page: number,
  pageSize: number,
): Promise<PageResult<SkillCandidateView>> {
  const res = await axiosForBackend.get('/api/memory/skill-candidates', {
    params: { bankId, status: status ?? '', page, pageSize },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function acceptSkillCandidate(
  bankId: string,
  id: string,
): Promise<SkillCandidateDecideResult> {
  const res = await axiosForBackend.post(
    `/api/memory/skill-candidates/${id}/accept`,
    { bankId },
    { timeout: 60000 },
  );
  assertNotForbidden(res);
  return res.data;
}

export async function mergeSkillCandidate(
  bankId: string,
  id: string,
  targetSkillId: string,
): Promise<SkillCandidateDecideResult> {
  const res = await axiosForBackend.post(
    `/api/memory/skill-candidates/${id}/merge`,
    { bankId, targetSkillId },
    { timeout: 180000 },
  );
  assertNotForbidden(res);
  return res.data;
}

export async function rejectSkillCandidate(
  bankId: string,
  id: string,
  reason: string,
): Promise<SkillCandidateDecideResult> {
  const res = await axiosForBackend.post(
    `/api/memory/skill-candidates/${id}/reject`,
    { bankId, reason },
    { timeout: 30000 },
  );
  assertNotForbidden(res);
  return res.data;
}

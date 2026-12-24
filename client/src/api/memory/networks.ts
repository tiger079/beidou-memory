import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type {
  ListQuery,
  MentalModel,
  MentalModelDryRunResult,
  Observation,
  PageResult,
  WorldFact,
  Experience,
} from '@shared/api.interface';

function withQuery(base: string, q: ListQuery): string {
  const params = new URLSearchParams();
  if (q.bankId) params.set('bankId', q.bankId);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  if (q.keyword) params.set('keyword', q.keyword);
  if (q.speaker) params.set('speaker', q.speaker);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export async function listFacts(q: ListQuery): Promise<PageResult<WorldFact>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/facts', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function listExperiences(q: ListQuery): Promise<PageResult<Experience>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/experiences', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function listObservations(q: ListQuery): Promise<PageResult<Observation>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/observations', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function listMentalModels(q: ListQuery): Promise<PageResult<MentalModel>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/mental-models', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function createMentalModel(bankId: string, question: string): Promise<MentalModel> {
  const res = await axiosForBackend({ url: '/api/memory/mental-models', method: 'POST', data: { bankId, question } });
  assertNotForbidden(res, '当前账号无权新建心智模型（403）');
  return res.data;
}

export async function deleteMentalModel(id: string): Promise<void> {
  const res = await axiosForBackend({ url: `/api/memory/mental-models/${id}`, method: 'DELETE' });
  assertNotForbidden(res, '当前账号无权删除心智模型（403）');
}

export async function refreshMentalModel(id: string): Promise<MentalModel> {
  const res = await axiosForBackend({ url: `/api/memory/mental-models/${id}/refresh`, method: 'POST', timeout: 180000 });
  assertNotForbidden(res, '当前账号无权刷新心智模型（403）');
  return res.data;
}

export async function dryRunMentalModel(id: string): Promise<MentalModelDryRunResult> {
  const res = await axiosForBackend({
    url: `/api/memory/mental-models/${id}/refresh`,
    method: 'POST',
    data: { dryRun: true },
    timeout: 180000,
  });
  assertNotForbidden(res, '当前账号无权预览心智模型刷新（403）');
  return res.data;
}

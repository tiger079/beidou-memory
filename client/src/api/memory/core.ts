import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type { RecallReq, RecallResponse, ReflectReq, ReflectResult, RetainReq, RetainResult } from '@shared/api.interface';

export async function retainMemory(req: RetainReq): Promise<RetainResult> {
  const res = await axiosForBackend({ url: '/api/memory/retain', method: 'POST', data: req });
  assertNotForbidden(res, '当前账号无权写入记忆（403）');
  return res.data;
}

export async function recallMemory(req: RecallReq): Promise<RecallResponse> {
  const res = await axiosForBackend({ url: '/api/memory/recall', method: 'POST', data: req, timeout: 180000 });
  assertNotForbidden(res, '当前账号无权执行检索（403）');
  return res.data;
}

export async function reflectMemory(req: ReflectReq): Promise<ReflectResult> {
  const res = await axiosForBackend({ url: '/api/memory/reflect', method: 'POST', data: req, timeout: 300000 });
  assertNotForbidden(res, '当前账号无权执行反思（403）');
  return res.data;
}

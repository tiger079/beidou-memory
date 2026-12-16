import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type {
  ApiCallLogList,
  ApiCallLogQuery,
  ApiKeyListResponse,
  ApiKeyRecord,
  BankEmbeddingConfig,
  BankSnapshotRecord,
  ClearBankResult,
  CreateApiKeyReq,
  CreateApiKeyResult,
  OperationActionReq,
  OperationActionResult,
  OperationTaskList,
  OperationTaskQuery,
  RestoreBankSnapshotResult,
  UpdateBankEmbeddingResult,
} from '@shared/api.interface';

/**
 * v1.93.0 补齐的缺口接口（接入凭证 / 调用记录 / 统一任务 / 快照 / 嵌入配置）。
 * 与 console.ts 分开，避免那个千行文件继续膨胀；两处都走同一个 http 门面。
 */

function query(base: string, params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]: [string, string | number | undefined]) => {
    if (value === undefined || value === '') return;
    search.set(key, String(value));
  });
  const qs: string = search.toString();
  return qs ? `${base}?${qs}` : base;
}

export async function listApiKeys(params: {
  agentId?: string;
  bankId?: string;
}): Promise<ApiKeyListResponse> {
  const res = await axiosForBackend({
    url: query('/api/memory/api-keys', params),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function createApiKey(req: CreateApiKeyReq): Promise<CreateApiKeyResult> {
  const res = await axiosForBackend({ url: '/api/memory/api-keys', method: 'POST', data: req });
  assertNotForbidden(res);
  return res.data;
}

export async function disableApiKey(id: string): Promise<{ record: ApiKeyRecord }> {
  const res = await axiosForBackend({
    url: `/api/memory/api-keys/${encodeURIComponent(id)}/disable`,
    method: 'POST',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listApiCallLogs(params: ApiCallLogQuery): Promise<ApiCallLogList> {
  const res = await axiosForBackend({
    url: query('/api/memory/api-call-logs', {
      bankId: params.bankId,
      agentId: params.agentId,
      channel: params.channel,
      page: params.page,
      pageSize: params.pageSize,
    }),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listOperations(params: OperationTaskQuery): Promise<OperationTaskList> {
  const res = await axiosForBackend({
    url: query('/api/memory/operations', {
      bankId: params.bankId,
      kind: params.kind,
      status: params.status,
      pageSize: params.pageSize,
    }),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function cancelOperation(req: OperationActionReq): Promise<OperationActionResult> {
  const res = await axiosForBackend({
    url: '/api/memory/operations/cancel',
    method: 'POST',
    data: req,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function retryOperation(req: OperationActionReq): Promise<OperationActionResult> {
  const res = await axiosForBackend({
    url: '/api/memory/operations/retry',
    method: 'POST',
    data: req,
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listBankSnapshots(bankId: string): Promise<BankSnapshotRecord[]> {
  const res = await axiosForBackend({
    url: query('/api/memory/bank-snapshots', { bankId }),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function snapshotBank(bankId: string): Promise<BankSnapshotRecord> {
  const res = await axiosForBackend({
    url: `/api/memory/banks/${encodeURIComponent(bankId)}/snapshot`,
    method: 'POST',
    data: {},
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function clearBank(bankId: string): Promise<ClearBankResult> {
  const res = await axiosForBackend({
    url: `/api/memory/banks/${encodeURIComponent(bankId)}/clear`,
    method: 'POST',
    data: {},
    timeout: 180000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function deleteBank(
  bankId: string,
  confirmName: string,
): Promise<{ snapshotId: string; deleted: Record<string, number> }> {
  const res = await axiosForBackend({
    url: `/api/memory/banks/${encodeURIComponent(bankId)}/delete`,
    method: 'POST',
    data: { confirmName },
    timeout: 180000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function restoreBankSnapshot(id: string): Promise<RestoreBankSnapshotResult> {
  const res = await axiosForBackend({
    url: `/api/memory/bank-snapshots/${encodeURIComponent(id)}/restore`,
    method: 'POST',
    timeout: 180000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function getBankEmbeddingConfig(bankId: string): Promise<BankEmbeddingConfig> {
  const res = await axiosForBackend({
    url: `/api/memory/banks/${encodeURIComponent(bankId)}/embedding-config`,
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function updateBankEmbeddingConfig(
  bankId: string,
  model: string | null,
): Promise<UpdateBankEmbeddingResult> {
  const res = await axiosForBackend({
    url: `/api/memory/banks/${encodeURIComponent(bankId)}/embedding-config`,
    method: 'PATCH',
    data: { model },
  });
  assertNotForbidden(res);
  return res.data;
}

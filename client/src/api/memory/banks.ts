import { axiosForBackend } from '@client/src/platform/http';
import { isAxiosError } from 'axios';
import { assertNotForbidden } from './http-guard';
import { getErrorMessage } from '@client/src/utils/api-error';
import type {
  BankImportReq,
  BankImportResult,
  BankListItem,
  CreateBankReq,
  MemoryBank,
  UpdateBankReq,
} from '@shared/api.interface';

export async function listBanks(): Promise<BankListItem[]> {
  const res = await axiosForBackend({ url: '/api/memory/banks', method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function getBank(bankId: string): Promise<MemoryBank> {
  const res = await axiosForBackend({ url: `/api/memory/banks/${bankId}`, method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

/** 库探活结果（v1.82.0 A3）："打不开"的成因要分得开，不能都变成一句加载失败。 */
export type BankProbe =
  | { status: 'ok'; bank: MemoryBank }
  | { status: 'not-found' }
  | { status: 'forbidden'; message: string }
  | { status: 'error'; message: string };

export async function probeBank(bankId: string): Promise<BankProbe> {
  try {
    const res = await axiosForBackend({
      url: `/api/memory/banks/${bankId}`,
      method: 'GET',
    });
    if (res.status === 403) {
      return {
        status: 'forbidden',
        message: String(res.data?.error?.message ?? ''),
      };
    }
    return { status: 'ok', bank: res.data as MemoryBank };
  } catch (err: unknown) {
    if (isAxiosError(err) && err.response?.status === 404) {
      return { status: 'not-found' };
    }
    if (isAxiosError(err) && err.response?.status === 403) {
      return {
        status: 'forbidden',
        message: String(err.response.data?.error?.message ?? ''),
      };
    }
    return { status: 'error', message: getErrorMessage(err, '') };
  }
}

export async function createBank(req: CreateBankReq): Promise<MemoryBank> {
  const res = await axiosForBackend({ url: '/api/memory/banks', method: 'POST', data: req });
  assertNotForbidden(res, '当前账号无权创建记忆库（403）');
  return res.data;
}

export async function updateBank(bankId: string, req: UpdateBankReq): Promise<MemoryBank> {
  const res = await axiosForBackend({ url: `/api/memory/banks/${bankId}`, method: 'PATCH', data: req });
  assertNotForbidden(res, '当前账号无权修改库档案（403）');
  return res.data;
}

/** 整库导入：从导出 JSON 恢复为新库（全量写入，显式长超时） */
export async function importBank(req: BankImportReq): Promise<BankImportResult> {
  const res = await axiosForBackend({
    url: '/api/memory/banks/import',
    method: 'POST',
    data: req,
    timeout: 300000,
  });
  assertNotForbidden(res, '当前账号无权导入记忆库（403）');
  return res.data;
}

import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type { BankOverview, GlobalOverview } from '@shared/api.interface';

export async function getGlobalOverview(days = 14): Promise<GlobalOverview> {
  const res = await axiosForBackend({
    url: '/api/memory/overview/global',
    method: 'GET',
    params: { days },
  });
  assertNotForbidden(res);
  return res.data;
}

export async function getBankOverview(
  bankId: string,
  days = 14,
): Promise<BankOverview> {
  const res = await axiosForBackend({
    url: '/api/memory/overview/bank',
    method: 'GET',
    params: { bankId, days },
  });
  assertNotForbidden(res);
  return res.data;
}

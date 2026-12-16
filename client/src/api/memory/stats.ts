import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type { DailyMemoryStats } from '@shared/api.interface';

/** bankId 缺省时为全局跨库口径（总览页用） */
export async function getDailyMemoryStats(
  bankId?: string,
  days = 14,
): Promise<DailyMemoryStats> {
  const res = await axiosForBackend({
    url: '/api/memory/stats/daily',
    method: 'GET',
    params: bankId ? { bankId, days } : { days },
  });
  assertNotForbidden(res);
  return res.data;
}

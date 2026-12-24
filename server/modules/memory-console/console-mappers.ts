import type { SkillEventItem } from '@shared/api.interface';
import { toIso } from './serialize.util';

export {
  serializeMemoryBank,
  type MemoryBankSource,
} from '@server/common/utils/bank-mapper';

/**
 * 控制台 API 共享映射/归一（单点，禁止各处再抄一份）。
 * 纯函数、无 DI，供 memory-console 与 memory 两侧引用。
 */

/** 分页入参归一：默认 page=1 / pageSize=20，pageSize 上限 100 */
export const resolvePage = (query: {
  page?: number | string;
  pageSize?: number | string;
}): { page: number; pageSize: number } => {
  const page = Number(query.page);
  const pageSize = Number(query.pageSize);
  return {
    page: Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1,
    pageSize:
      Number.isFinite(pageSize) && pageSize >= 1
        ? Math.min(Math.floor(pageSize), 100)
        : 20,
  };
};

/** skill_events 表读取行中 SkillEventItem 契约所需字段 */
export interface SkillEventSource {
  id: string;
  skillId: string;
  eventType: string;
  payloadJson: unknown;
  createdAt: Date;
}

/** SkillEventItem 契约序列化（payload 非对象时回退空对象） */
export const serializeSkillEvent = (
  row: SkillEventSource,
): SkillEventItem => ({
  id: row.id,
  skillId: row.skillId,
  eventType: row.eventType as SkillEventItem['eventType'],
  payload:
    row.payloadJson !== null &&
    typeof row.payloadJson === 'object' &&
    !Array.isArray(row.payloadJson)
      ? (row.payloadJson as Record<string, unknown>)
      : {},
  createdAt: toIso(row.createdAt),
});

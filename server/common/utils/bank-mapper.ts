import type { MemoryBank } from '@shared/api.interface';
import { toIso } from './serialize';

/** banks 表读取行中 MemoryBank 契约所需字段 */
export interface MemoryBankSource {
  id: string;
  name: string;
  background: string;
  skepticism: number;
  literalism: number;
  empathy: number;
  recallPruneEnabled: boolean;
  recallDedupEnabled: boolean;
  preferObservations: boolean;
  recallGateEnabled: boolean;
  recallMinScore: number | null;
  recallSkillGateEnabled: boolean;
  recallGraphEnabled: boolean;
  linkIncrementalOnRetain: boolean;
  linkSemanticThreshold?: number | null;
  isShared: boolean;
  createdAt: Date;
}

/** MemoryBank 契约序列化（16 字段，shared/api.interface.ts 为准；单点，禁止再抄） */
export const serializeMemoryBank = (row: MemoryBankSource): MemoryBank => ({
  id: row.id,
  name: row.name,
  background: row.background,
  skepticism: row.skepticism,
  literalism: row.literalism,
  empathy: row.empathy,
  recallPruneEnabled: row.recallPruneEnabled,
  recallDedupEnabled: row.recallDedupEnabled,
  preferObservations: row.preferObservations,
  recallGateEnabled: row.recallGateEnabled,
  recallMinScore: row.recallMinScore,
  recallSkillGateEnabled: row.recallSkillGateEnabled,
  recallGraphEnabled: row.recallGraphEnabled,
  linkIncrementalOnRetain: row.linkIncrementalOnRetain,
  linkSemanticThreshold: row.linkSemanticThreshold ?? null,
  isShared: row.isShared,
  createdAt: toIso(row.createdAt),
});

import type { MemoryNetworkType, Speaker } from '@shared/api.interface';

/** 单通道出口命中上限 */
export const CHANNEL_LIMIT = 40;
/** 向量通道每表取多少条（影子列 ANN 路径与原列精确路径共用，保证两侧口径一致） */
export const VECTOR_LIMIT = 40;
/** 单路拉取的候选上限（融合前，留出跨表合并后的裁剪空间） */
export const CHANNEL_FETCH_LIMIT = 80;
/** cosine 距离阈值：实测相关文本 ≤0.46、无关文本 ≥0.68，取拐点 0.6 */
export const VECTOR_DISTANCE_MAX = 0.6;

export interface MemoryRowData {
  id: string;
  network: MemoryNetworkType;
  content: string;
  sourceRef: string | null;
  /** 会话多样性分组键（world_facts.source / experiences.taskId），null 不受限 */
  diversityKey: string | null;
  occurredAt: Date | null;
  createdAt: Date;
  confidence: number | null;
  entities: string[];
  refId: string | null;
  /** world_facts 日期粒度 day/month/year，粗日期封顶 recency */
  datePrecision?: string | null;
  /** observation 佐证次数，参与 proof boost */
  proofCount?: number;
  /** v1.94.0 说话人归属（未标注为 null） */
  speaker?: Speaker | null;
  /** v1.94.0 标签 */
  tags?: string[];
  /** v1.94.0 写入时的自由上下文 */
  context?: string | null;
}

/** 有效时间：仅取发生时间，缺失不回退入库时间（无时间线索对 recency 呈中性） */
export function effectiveDate(row: MemoryRowData | undefined): Date | null {
  return row ? row.occurredAt : null;
}

import type { PostgresJsDatabase } from '@server/database/database.provider';
import {
  readAnnShadowConfig,
  type AnnShadowConfig,
} from '@server/modules/ai-providers/ann-shadow.config';
import { annIndexReady } from './channel-vector-ann';

/**
 * 向量通道查询策略（v1.57.4）。
 *
 * 形态归属：**shared 中的自部署钩子，且集中在本文件**。
 * `channel-vector.ts` 位于共享核心召回路径，它只调 `selectVectorQuery()`
 * 并按返回的 plan 执行，自己不做任何「托管 / 自部署」判断——线上后续重构召回时
 * 不会顺手删改自部署分支，自部署概念也不会长出第二处。
 *
 * **托管分支永不激活**：`EMBED_ANN_SHADOW` 缺省 off，且 provider 非
 * `openai-compat` 时 `readAnnShadowConfig()` 硬关，托管线上恒为 `exact`。
 *
 * 为什么索引不可用要退精确路径：缺索引的 ANN 是「全表扫 halfvec + 全量重排」，
 * 比原列精确查询更贵（v1.57.1 客户实测）。
 */

export type VectorQueryPlan =
  | { kind: 'exact' }
  | { kind: 'ann-shadow'; config: AnnShadowConfig };

/** 纯决策（可单测）：配置关闭或索引不可用 → 原列精确路径 */
export function decideVectorQuery(
  config: AnnShadowConfig,
  indexReady: boolean,
): VectorQueryPlan {
  if (!config.active || !indexReady) return { kind: 'exact' };
  return { kind: 'ann-shadow', config };
}

/** 运行时决策：读配置 + 探测影子列索引是否存在 */
export async function selectVectorQuery(
  db: PostgresJsDatabase,
): Promise<VectorQueryPlan> {
  const config: AnnShadowConfig = readAnnShadowConfig();
  if (!config.active) return { kind: 'exact' };
  return decideVectorQuery(config, await annIndexReady(db));
}

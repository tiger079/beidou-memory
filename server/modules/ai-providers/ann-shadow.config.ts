import { readBoolEnv, readIntEnv, readRawEnv } from '@server/common/utils/env';
import {
  resolveAiProviderKind,
  type AiProviderKind,
} from './ai-providers.types';

/**
 * ANN 影子列配置（v1.57.0）。
 *
 * 背景：客户端点只提供 4096 维嵌入，pgvector 的 HNSW 上限是 2000，
 * 直接建索引会失败；影子列把前 4000 维降为 halfvec 建 HNSW，最终排序仍用全量原列。
 *
 * 物理隔离：影子列/函数/触发器只存在于自部署的 `deploy/db/local/ann-shadow.sql`，
 * 不进 `server/database/schema.ts`，因此 ORM 看不到它、导出与导入天然不含它。
 * 本模块是应用侧唯一的开关与参数入口。
 */

/** 影子列覆盖的三张记忆网络表（与 deploy/db/local/ann-shadow.sql 同源） */
export const ANN_SHADOW_TABLES = [
  'world_facts',
  'experiences',
  'observations',
] as const;

/** halfvec 的 HNSW 上限：超过这个维度只能截断 */
export const ANN_HNSW_MAX_DIMS = 4000;

export interface AnnShadowConfig {
  /** 查询路径是否启用影子列 */
  active: boolean;
  /** 未启用原因（启动自检与日志用，避免"以为开着" ） */
  reason: string;
  /** 原列维度（LLM_EMBED_DIMS） */
  dims: number;
  /** 影子列维度 = min(dims, 4000) */
  annDims: number;
  /** ANN 候选数 K：先用影子列取 K 条，再用原列精确重排 */
  candidates: number;
  /** HNSW 查询时候选质量（默认 40 偏小） */
  efSearch: number;
  /** 迭代扫描上限（仅 pgvector ≥ 0.8 生效） */
  maxScanTuples: number;
}

/**
 * 读配置。启用需要三个条件同时成立：
 * 1. 自部署（openai-compat）——托管形态库结构与数据契约都不含影子列，必须硬关；
 * 2. 显式开启 `EMBED_ANN_SHADOW=on`（默认 off，保证默认行为与改造前完全一致）；
 * 3. 维度 > 2000——否则 initdb 不会生成影子列，查它会直接报列不存在。
 */
export function readAnnShadowConfig(
  provider: AiProviderKind = resolveAiProviderKind(),
): AnnShadowConfig {
  const dims: number = readIntEnv('LLM_EMBED_DIMS', 1024);
  const base: Omit<AnnShadowConfig, 'active' | 'reason'> = {
    dims,
    annDims: Math.min(dims, ANN_HNSW_MAX_DIMS),
    candidates: readIntEnv('EMBED_ANN_CANDIDATES', 100),
    efSearch: readIntEnv('EMBED_ANN_EF_SEARCH', 100),
    maxScanTuples: readIntEnv('EMBED_ANN_MAX_SCAN_TUPLES', 20000),
  };
  if (provider !== 'openai-compat') {
    return {
      ...base,
      active: false,
      reason: `provider=${provider}（托管形态不生成影子列）`,
    };
  }
  if (!readBoolEnv('EMBED_ANN_SHADOW', false)) {
    // 回显**实际读到的原始值**：写死 `off` 会让 `=on` 却未生效的排障被误导（v1.57.1 踩到）
    const raw: string = readRawEnv('EMBED_ANN_SHADOW');
    return {
      ...base,
      active: false,
      reason:
        raw === ''
          ? 'EMBED_ANN_SHADOW 未设置（默认 off）'
          : `EMBED_ANN_SHADOW=${raw}`,
    };
  }
  if (dims <= 2000) {
    return {
      ...base,
      active: false,
      reason: `dims=${dims} ≤ 2000，使用原列索引`,
    };
  }
  return { ...base, active: true, reason: '' };
}

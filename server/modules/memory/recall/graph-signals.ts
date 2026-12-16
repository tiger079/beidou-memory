import type { ChannelHit, ChannelResult, RrfEntry } from '@shared/api.interface';
import type { MemoryRowData } from './recall.shared';
import { readFloatEnv } from '@server/common/utils/env';

/**
 * graph 通道计分参数（v1.46.1 参数化，供 A/B 扫描调参）：
 * 缺省全部 0/1 = 现行单信号口径（temporal 0.5×边权、semantic 边权、
 * entity/causal 1.0），行为零变化。环境变量开启信号分量：
 * - GRAPH_ENTITY_SIGNAL：tanh(共享实体数×0.5) 的系数（官方 link_expansion 实体信号）
 * - GRAPH_CAUSAL_BOOST：causal 边权放大系数（官方 ×2，本库实测放大挤占候选）
 * - GRAPH_SEMANTIC_SIGNAL：semantic 边权计入信号的系数
 * - GRAPH_RRF_WEIGHT：graph 路在最终 RRF 融合中的权重，缺省 0.3：
 *   v1.46.1 离线扫描（tmp/graph-sweep-result.json）w≤0.3 保住五路基线
 *   recall@5 73.4%，w≥0.5 回退 70.5%（q16 真值被图邻居挤出 top5）；
 *   图邻居只补位不抢占五路真值排名，env 可调回 1 对照
 */
export interface GraphSignalConfig {
  entitySignal: number;
  causalBoost: number;
  semanticSignal: number;
  rrfWeight: number;
}

export function graphSignalConfigFromEnv(): GraphSignalConfig {
  return {
    entitySignal: readFloatEnv('GRAPH_ENTITY_SIGNAL', 0, 10),
    causalBoost: readFloatEnv('GRAPH_CAUSAL_BOOST', 0, 10),
    semanticSignal: readFloatEnv('GRAPH_SEMANTIC_SIGNAL', 0, 10),
    rrfWeight: readFloatEnv('GRAPH_RRF_WEIGHT', 0.3, 1),
  };
}

/** temporal 族边衰减权重：时间链邻居信号弱于语义/实体边 */
const GRAPH_TEMPORAL_WEIGHT = 0.5;
/** 实体信号 tanh 斜率（官方 link_expansion：共享实体数×0.5） */
const GRAPH_ENTITY_FACTOR = 0.5;

interface GraphEdgeRow {
  srcMemoryId: string;
  dstMemoryId: string;
  linkFamily: string;
  weight: number;
}

/**
 * 单条边的邻居得分：
 * - temporal 边固定 seedScore×0.5×边权（不参与信号配置）；
 * - 其余族 seedScore × (entitySignal×tanh(共享实体×0.5)
 *   + semanticSignal×semantic 边权 + causalBoost×causal 边权)；
 * - 信号全零（缺省配置或 entity 边零共享实体）回退 seedScore×1.0 保持既有行为。
 */
export function edgeScore(
  edge: GraphEdgeRow,
  seedScore: number,
  sharedCount: number,
  config: GraphSignalConfig,
): number {
  if (edge.linkFamily === 'temporal') {
    return seedScore * GRAPH_TEMPORAL_WEIGHT * edge.weight;
  }
  const entityPart =
    config.entitySignal * Math.tanh(sharedCount * GRAPH_ENTITY_FACTOR);
  const semanticPart =
    edge.linkFamily === 'semantic' ? config.semanticSignal * edge.weight : 0;
  const causalPart =
    edge.linkFamily === 'causal' ? config.causalBoost * edge.weight : 0;
  const combined = entityPart + semanticPart + causalPart;
  if (combined === 0) return seedScore * 1.0;
  return seedScore * combined;
}

/** 两记忆共享实体数（lower 归一去重，实体名来自写入侧打标） */
export function sharedEntityCount(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b.map((name: string) => name.toLowerCase()));
  let count = 0;
  const seen = new Set<string>();
  for (const name of a) {
    const lower = name.toLowerCase();
    if (setB.has(lower) && !seen.has(lower)) {
      seen.add(lower);
      count += 1;
    }
  }
  return count;
}

/** 邻居命中组装：按得分降序截断到单通道上限 */
export function buildGraphHits(
  metaRows: MemoryRowData[],
  neighborScore: Map<string, number>,
  channelLimit: number,
): ChannelHit[] {
  return metaRows
    .map((row: MemoryRowData) => ({
      id: row.id,
      network: row.network,
      content: row.content,
      score: neighborScore.get(row.id) ?? 0,
    }))
    .sort((a: ChannelHit, b: ChannelHit) => b.score - a.score)
    .slice(0, channelLimit);
}

export type GraphSeedEntry = RrfEntry;
export type GraphChannelResult = ChannelResult;

import { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, desc, inArray, or } from 'drizzle-orm';
import type { ChannelResult, RrfEntry } from '@shared/api.interface';
import { memoryLinks } from '@server/database/schema';
import { readIntEnv } from '@server/common/utils/env';
import { fuseChannels } from './fusion';
import { CHANNEL_LIMIT, type MemoryRowData } from './recall.shared';
import { fetchRowMeta } from './row-meta';
import {
  buildGraphHits,
  edgeScore,
  graphSignalConfigFromEnv,
  sharedEntityCount,
  type GraphSignalConfig,
} from './graph-signals';

/** graph 通道种子上限：取基础五路融合序前 N 作为扩散种子 */
const GRAPH_SEED_LIMIT = 16;
/** graph 通道读边上限 */
const GRAPH_EDGE_LIMIT = 80;
/** graph 通道邻居节点上限 */
const GRAPH_NEIGHBOR_LIMIT = 16;
/**
 * graph 通道硬超时（毫秒）。graph 是五路 Promise.all 之后的串行 await，
 * 无超时时单次挂起会拖长整条召回；与实体通道同构，超时降级空命中。
 */
const GRAPH_CHANNEL_TIMEOUT_MS = readIntEnv('RECALL_GRAPH_TIMEOUT_MS', 500);

/**
 * 第六路 graph：以基础五路的融合序前 GRAPH_SEED_LIMIT 条为种子，
 * 沿 memory_links 一跳扩散出邻居记忆；邻居得分见 graph-signals.edgeScore：
 * 缺省单信号口径（temporal ×0.5×边权重、semantic 用边 weight、entity/causal ×1.0），
 * GRAPH_ENTITY_SIGNAL / GRAPH_CAUSAL_BOOST / GRAPH_SEMANTIC_SIGNAL 可开启信号分量。
 * v1.46.0 官方三信号缺省值实测净回退（tmp/eval/graph-ab-v146.md），
 * v1.46.1 参数化供 A/B 扫描，默认保持单信号。
 * 读边 GRAPH_EDGE_LIMIT、邻居 GRAPH_NEIGHBOR_LIMIT；失败降级空命中
 */
export async function graphChannel(
  db: PostgresJsDatabase,
  logger: Logger,
  bankIds: string[],
  baseChannels: ChannelResult[],
): Promise<ChannelResult> {
  try {
    const seeds = fuseChannels(baseChannels, GRAPH_SEED_LIMIT);
    if (seeds.length === 0) return { channel: 'graph', hits: [] };
    const seedIds = new Set(seeds.map((e: RrfEntry) => e.id));
    const seedScoreById = new Map(
      seeds.map((e: RrfEntry) => [e.id, e.score]),
    );
    const edges = await db
      .select({
        srcMemoryId: memoryLinks.srcMemoryId,
        dstMemoryId: memoryLinks.dstMemoryId,
        linkFamily: memoryLinks.linkFamily,
        weight: memoryLinks.weight,
      })
      .from(memoryLinks)
      .where(
        and(
          inArray(memoryLinks.bankId, bankIds),
          or(
            inArray(
              memoryLinks.srcMemoryId,
              [...seedIds],
            ),
            inArray(memoryLinks.dstMemoryId, [...seedIds]),
          ),
        ),
      )
      .orderBy(desc(memoryLinks.weight))
      .limit(GRAPH_EDGE_LIMIT);

    const config: GraphSignalConfig = graphSignalConfigFromEnv();
    // 实体信号开启时才取元信息算共享实体（缺省配置零额外查询）
    let entitiesById = new Map<string, string[]>();
    if (config.entitySignal > 0) {
      const neighborIds = new Set<string>();
      for (const edge of edges) {
        const srcIsSeed = seedIds.has(edge.srcMemoryId);
        const dstIsSeed = seedIds.has(edge.dstMemoryId);
        if (srcIsSeed && dstIsSeed) continue;
        neighborIds.add(srcIsSeed ? edge.dstMemoryId : edge.srcMemoryId);
      }
      if (neighborIds.size > 0) {
        const rows: MemoryRowData[] = await fetchRowMeta(db, [
          ...seedIds,
          ...neighborIds,
        ]);
        entitiesById = new Map(
          rows.map((row: MemoryRowData) => [row.id, row.entities]),
        );
      }
    }

    const neighborScore = new Map<string, number>();
    for (const edge of edges) {
      const srcIsSeed = seedIds.has(edge.srcMemoryId);
      const dstIsSeed = seedIds.has(edge.dstMemoryId);
      if (srcIsSeed && dstIsSeed) continue;
      const seedId = srcIsSeed ? edge.srcMemoryId : edge.dstMemoryId;
      const otherId = srcIsSeed ? edge.dstMemoryId : edge.srcMemoryId;
      const seedScore = seedScoreById.get(seedId);
      if (seedScore === undefined) continue;
      const shared =
        config.entitySignal > 0
          ? sharedEntityCount(
              entitiesById.get(seedId) ?? [],
              entitiesById.get(otherId) ?? [],
            )
          : 0;
      const score = edgeScore(edge, seedScore, shared, config);
      const existing = neighborScore.get(otherId);
      if (existing === undefined || score > existing) {
        neighborScore.set(otherId, score);
      }
    }
    if (neighborScore.size === 0) return { channel: 'graph', hits: [] };
    const topNeighborIds: string[] = [...neighborScore.entries()]
      .sort((a: [string, number], b: [string, number]) => b[1] - a[1])
      .slice(0, GRAPH_NEIGHBOR_LIMIT)
      .map(([id]: [string, number]) => id);
    const metaRows: MemoryRowData[] = await fetchRowMeta(db, topNeighborIds);
    const hits = buildGraphHits(metaRows, neighborScore, CHANNEL_LIMIT);
    return { channel: 'graph', hits };
  } catch (error) {
    logger.warn(
      `graph 通道降级（失败返回空命中）: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return { channel: 'graph', hits: [] };
  }
}

/** graph 通道超时保护：超时/失败降级返回空命中，trace 标记 graphDegraded */
export async function graphChannelWithTimeout(
  db: PostgresJsDatabase,
  logger: Logger,
  bankIds: string[],
  baseChannels: ChannelResult[],
): Promise<{ result: ChannelResult; degraded: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      graphChannel(db, logger, bankIds, baseChannels),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('graph channel timeout')),
          GRAPH_CHANNEL_TIMEOUT_MS,
        );
      }),
    ]);
    return { result, degraded: false };
  } catch (error) {
    logger.warn(
      `graph 通道降级（超时或失败，返回空命中）: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return { result: { channel: 'graph', hits: [] }, degraded: true };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

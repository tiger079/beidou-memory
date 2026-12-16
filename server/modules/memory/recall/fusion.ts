import type {
  ChannelHit,
  ChannelResult,
  MemoryNetworkType,
  RrfEntry,
} from '@shared/api.interface';

/** 多流命中奖励强度：融合分 × (1 + BONUS × (命中流数 - 1)) */
const MULTI_CHANNEL_BONUS = 0.05;

export function fuseChannels(
  channels: ChannelResult[],
  limit: number,
  networks?: MemoryNetworkType[],
  channelWeights?: Partial<Record<ChannelResult['channel'], number>>,
): RrfEntry[] {
  const allow =
    networks === undefined || networks.length === 0
      ? null
      : new Set<MemoryNetworkType>(networks);
  // 网络限定在计分前过滤：排名连续、归一化分母只计存活流，
  // 被排除网络不占候选名额（对齐官方 recall types 语义）
  const scoped: ChannelResult[] =
    allow === null
      ? channels
      : channels.map((c: ChannelResult) => ({
          ...c,
          hits: c.hits.filter((h: ChannelHit) => allow.has(h.network)),
        }));
  const scores = new Map<
    string,
    { entry: Omit<RrfEntry, 'score'>; score: number }
  >();
  for (const channel of scoped) {
    const weight: number = channelWeights?.[channel.channel] ?? 1;
    if (weight <= 0) continue;
    channel.hits.forEach((hit: ChannelHit, index: number) => {
      const rank = index + 1;
      const existing = scores.get(hit.id);
      if (existing) {
        existing.score += weight / (60 + rank);
        if (!existing.entry.channels.includes(channel.channel)) {
          existing.entry.channels.push(channel.channel);
        }
      } else {
        scores.set(hit.id, {
          entry: {
            id: hit.id,
            network: hit.network,
            content: hit.content,
            channels: [channel.channel],
          },
          score: weight / (60 + rank),
        });
      }
    });
  }
  if (scores.size === 0) return [];
  // 加权 RRF 归一化（S2）：除以活跃流可达最大值 Σ w/(k+1)，
  // 静默流不计入分母，单流命中不被系统性压低；
  // 再对多流同时命中乘奖励 1 + BONUS × (流数-1)，跨路共同命中是强相关信号
  const activeChannels = scoped.filter(
    (c: ChannelResult) =>
      c.hits.length > 0 && (channelWeights?.[c.channel] ?? 1) > 0,
  );
  const maxReachable =
    activeChannels.reduce(
      (acc: number, c: ChannelResult) =>
        acc + (channelWeights?.[c.channel] ?? 1),
      0,
    ) / (60 + 1);
  if (maxReachable === 0) return [];
  return [...scores.values()]
    .map((v: { entry: Omit<RrfEntry, 'score'>; score: number }) => ({
      ...v.entry,
      score:
        (v.score / maxReachable) *
        (1 + MULTI_CHANNEL_BONUS * (v.entry.channels.length - 1)),
    }))
    .sort((a: RrfEntry, b: RrfEntry) => b.score - a.score)
    .slice(0, limit);
}

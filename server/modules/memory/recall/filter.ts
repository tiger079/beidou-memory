import {
  isSpeaker,
  type ChannelResult,
  type Speaker,
} from '@shared/api.interface';

/** 召回过滤条件（v1.94.0）：融合前在候选期剔除，不占后续预算与名额 */
export interface RecallFilter {
  speakers: Speaker[];
  tags: string[];
}

export interface RecalledRowMeta {
  speaker?: Speaker | null;
  tags?: string[];
}

/** 请求侧过滤条件归一：非法 speaker 直接忽略（DTO 已校验，这里只做守卫） */
export function parseRecallFilter(input: {
  speakers?: string[];
  tags?: string[];
}): RecallFilter | null {
  const speakers: Speaker[] = Array.isArray(input.speakers)
    ? input.speakers.filter((value: string): value is Speaker => isSpeaker(value))
    : [];
  const tags: string[] = Array.isArray(input.tags)
    ? [...new Set(input.tags.map((tag: string) => tag.trim()).filter((t: string) => t.length > 0))]
    : [];
  if (speakers.length === 0 && tags.length === 0) return null;
  return { speakers, tags };
}

/** 标签匹配：多值 AND；元素以 `:*` 结尾时按前缀通配（如 `user:*`） */
export function matchesTags(
  rowTags: string[],
  requiredTags: string[],
): boolean {
  if (requiredTags.length === 0) return true;
  return requiredTags.every((required: string): boolean => {
    if (required.endsWith(':*')) {
      const prefix: string = required.slice(0, -1);
      return rowTags.some((tag: string) => tag.startsWith(prefix));
    }
    return rowTags.includes(required);
  });
}

/** 单行是否满足说话人与标签条件（speaker 为 null 的行只在未指定 speakers 时通过） */
export function matchesFilter(
  row: RecalledRowMeta | undefined,
  filter: RecallFilter,
): boolean {
  if (filter.speakers.length > 0) {
    if (row === undefined || row.speaker === null || row.speaker === undefined) {
      return false;
    }
    if (!filter.speakers.includes(row.speaker)) return false;
  }
  if (!matchesTags(row?.tags ?? [], filter.tags)) return false;
  return true;
}

/** 各路通道出口统一过滤：命中被剔除后仍走原 RRF 融合，被剔条目不留痕 */
export function filterChannels(
  channels: ChannelResult[],
  metaById: Map<string, RecalledRowMeta>,
  filter: RecallFilter,
): { channels: ChannelResult[]; dropped: number } {
  let dropped = 0;
  const filtered: ChannelResult[] = channels.map(
    (channel: ChannelResult): ChannelResult => {
      const hits = channel.hits.filter((hit): boolean => {
        const ok: boolean = matchesFilter(metaById.get(hit.id), filter);
        if (!ok) dropped += 1;
        return ok;
      });
      return { channel: channel.channel, hits };
    },
  );
  return { channels: filtered, dropped };
}

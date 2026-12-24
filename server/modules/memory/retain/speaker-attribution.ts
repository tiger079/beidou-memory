import {
  isSpeaker,
  type RetainMessage,
  type Speaker,
} from '@shared/api.interface';
import {
  assignSpeakerBySegment,
  parseMarkedText,
  type SpeakerSegment,
} from '@shared/speaker-text';
import type { ExtractedFact } from '../ai.service';

/** 归属输入：单说话人兜底 + 带标记原文（messages 场景才有区间） */
export interface SpeakerAttributionInput {
  defaultSpeaker: Speaker | null;
  segments: SpeakerSegment[];
  text: string;
}

export interface SpeakerAttribution {
  facts: ExtractedFact[];
  experiences: string[];
  experienceSpeakers: (Speaker | null)[];
  /** 模型回了非法 speaker 的条数（落 null，不猜、不兜底） */
  invalid: number;
}

/** 从审计信封里读回的 messages（后台排空路径重建区间用） */
export function segmentsOf(
  messages: RetainMessage[] | undefined,
  text: string,
): SpeakerSegment[] {
  if (messages !== undefined && messages.length > 0) {
    return parseMarkedText(text);
  }
  return [];
}

/**
 * 逐条事实归属（v1.94.0，优先级严格自上而下）：
 * ① 模型回传且命中枚举 → 用它（来源轮次的角色，非模型自猜）；
 * ② 模型没给/给了非法值 → 按正文在带标记原文里的区间确定性定位；
 * ③ 仍定位不到 → 单说话人兜底；都没有 → null。
 */
export function attributeSpeakers(
  facts: ExtractedFact[],
  experiences: string[],
  input: SpeakerAttributionInput,
): SpeakerAttribution {
  let invalid = 0;
  const resolvedFacts: ExtractedFact[] = facts.map(
    (fact: ExtractedFact): ExtractedFact => {
      const raw: string = fact.speaker.trim();
      if (raw.length > 0) {
        if (isSpeaker(raw)) return { ...fact, speaker: raw };
        invalid += 1;
      }
      const bySegment: Speaker | null = assignSpeakerBySegment(
        fact.content,
        input.segments,
        input.text,
      );
      return {
        ...fact,
        speaker: (bySegment ?? input.defaultSpeaker ?? '').toString(),
      };
    },
  );
  const experienceSpeakers: (Speaker | null)[] = experiences.map(
    (content: string): Speaker | null =>
      assignSpeakerBySegment(content, input.segments, input.text) ??
      input.defaultSpeaker,
  );
  return {
    facts: resolvedFacts,
    experiences,
    experienceSpeakers,
    invalid,
  };
}

/** 一批事实里唯一说话人（多值或全空时为 null）：观察整合的继承口径 */
export function singleSpeakerOf(
  speakers: (Speaker | null)[],
  fallback: Speaker | null,
): Speaker | null {
  const distinct: Set<string> = new Set(
    speakers.filter((s: Speaker | null): s is Speaker => s !== null),
  );
  if (distinct.size === 1) return [...distinct][0] as Speaker;
  if (distinct.size === 0) return fallback;
  return null;
}

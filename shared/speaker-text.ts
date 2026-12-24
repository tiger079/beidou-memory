import {
  isRetainMessageRole,
  isSpeaker,
  type RetainMessage,
  type Speaker,
} from './api.interface';

/** 拼装后的一行：字符区间用于模型没回 speaker 时的确定性兜底定位 */
export interface SpeakerSegment {
  speaker: Speaker;
  start: number;
  end: number;
}

export interface ComposedSpeakerText {
  text: string;
  segments: SpeakerSegment[];
}

/** 轮次标记与正文之间的分隔（拼装与兜底定位共用同一形状） */
const MARKER_PATTERN = /^\[(user|assistant|system|tool|external)\]\s*/u;

const lineOf = (speaker: Speaker, content: string): string =>
  `[${speaker}] ${content}`;

/**
 * 结构化轮次 → 带标记原文。角色与 Speaker 同名（tool 即工具返回），
 * 每行记一段字符区间，供 `assignSpeakerBySegment` 兜底定位。
 */
export function composeMessageText(
  messages: RetainMessage[],
): ComposedSpeakerText {
  const segments: SpeakerSegment[] = [];
  const lines: string[] = [];
  let cursor = 0;
  for (const message of messages) {
    const content: string = message.content.trim();
    if (content.length === 0) continue;
    const line: string = lineOf(message.role, content);
    if (lines.length > 0) cursor += 1; // '\n'
    const start: number = cursor + line.length - content.length;
    lines.push(line);
    cursor += line.length;
    segments.push({ speaker: message.role, start, end: start + content.length });
  }
  return { text: lines.join('\n'), segments };
}

/** 单说话人 → 带标记原文（整段归属该说话人） */
export function composeSingleSpeakerText(
  speaker: Speaker,
  content: string,
): ComposedSpeakerText {
  const body: string = content.trim();
  const text: string = lineOf(speaker, body);
  const start: number = text.length - body.length;
  return {
    text,
    segments: [{ speaker, start, end: start + body.length }],
  };
}

const normalize = (value: string): string =>
  value
    .replace(/\s+/gu, '')
    .replace(/[“”"'‘’]/gu, '')
    .toLowerCase();

interface NormalizedSegment extends SpeakerSegment {
  plain: string;
}

/**
 * 确定性兜底：抽取结果没给 speaker 时，按正文在该轮原文里的字符区间定位。
 * 完全匹配不到（模型改写过句子）返回 null —— 不猜、不兜底成 assistant。
 */
export function assignSpeakerBySegment(
  factContent: string,
  segments: SpeakerSegment[],
  text: string,
): Speaker | null {
  if (segments.length === 0 || factContent.trim().length === 0) return null;
  if (segments.length === 1) return segments[0].speaker;
  const normalizedSegments: NormalizedSegment[] = segments.map(
    (segment: SpeakerSegment): NormalizedSegment => {
      const raw: string = text.slice(segment.start, segment.end);
      const plain: string = normalize(raw);
      return { ...segment, plain };
    },
  );
  const target: string = normalize(factContent);
  if (target.length === 0) return null;
  for (const segment of normalizedSegments) {
    if (segment.plain.includes(target) || target.includes(segment.plain)) {
      return segment.speaker;
    }
  }
  // 模型轻微改写：取与目标共享最长连续片段的那一轮（片段需达目标长度 60%）
  let best: { speaker: Speaker; ratio: number } | null = null;
  for (const segment of normalizedSegments) {
    const ratio: number =
      longestCommonRunLength(segment.plain, target) / target.length;
    if (ratio >= 0.6 && (best === null || ratio > best.ratio)) {
      best = { speaker: segment.speaker, ratio };
    }
  }
  return best === null ? null : best.speaker;
}

/** 最长公共子串长度（DP 两行滚动；单条事实与单轮正文都在千字符级） */
function longestCommonRunLength(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;
  let previous: number[] = new Array<number>(b.length + 1).fill(0);
  let best: number = 0;
  for (let i = 1; i <= a.length; i += 1) {
    const current: number[] = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = previous[j - 1] + 1;
        if (current[j] > best) best = current[j];
      }
    }
    previous = current;
  }
  return best;
}

/** 从拼装原文里剥掉行首标记，判断这段文本是否已是带标记形态 */
export function hasSpeakerMarkers(text: string): boolean {
  return text.split('\n').some((line: string): boolean =>
    MARKER_PATTERN.test(line),
  );
}

/**
 * 从已拼好的带标记原文还原每轮区间：后台排空与降级重试读到的只有 content，
 * 靠它重建归属依据，不必把区间存进审计信封。
 */
export function parseMarkedText(text: string): SpeakerSegment[] {
  const segments: SpeakerSegment[] = [];
  let cursor = 0;
  const lines: string[] = text.split('\n');
  for (const line of lines) {
    const matched: RegExpMatchArray | null = line.match(MARKER_PATTERN);
    const lineLength: number = line.length;
    if (matched !== null) {
      const role: string = matched[1];
      if (isSpeaker(role)) {
        const start: number = cursor + matched[0].length;
        segments.push({ speaker: role, start, end: cursor + lineLength });
      }
    }
    cursor += lineLength + 1;
  }
  return segments;
}

/** 校验请求侧的说话人/轮次组合（DTO 之外的服务端二次守卫，返回错误文案或 null） */
export function validateSpeakerInput(input: {
  speaker?: string;
  messages?: { role: string; content: string }[];
  content?: string;
}): string | null {
  const hasMessages: boolean =
    Array.isArray(input.messages) && input.messages.length > 0;
  if (input.speaker !== undefined && hasMessages) {
    return 'speaker 与 messages 互斥，只能二选一';
  }
  if (input.speaker !== undefined && !isSpeaker(input.speaker)) {
    return `speaker 取值必须是 ${'user/assistant/system/tool/external'}`;
  }
  if (hasMessages) {
    if ((input.content ?? '').trim().length > 0) {
      return '给出 messages 时不要再传 content（原文由 messages 拼装）';
    }
    for (const message of input.messages ?? []) {
      if (!isRetainMessageRole(message.role)) {
        return 'messages[].role 取值必须是 user/assistant/system/tool';
      }
      if (message.content.trim().length === 0) {
        return 'messages[].content 不能为空';
      }
    }
  }
  return null;
}

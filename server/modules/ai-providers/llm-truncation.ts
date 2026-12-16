import { LlmOutputTruncatedError } from './ai-providers.types';

/**
 * 截断判定（v1.57.3 下沉到共享层）。
 *
 * 两条 provider 通道共用同一份判定：
 * - `openai-compat`（自部署）从 `/chat/completions` 拿 `finish_reason`；
 * - `hosted`（托管）平台插件通道不透传，`readFinishReason` 返回 `undefined`，
 *   provider 会显式记录「平台未提供 finish_reason」——**不假装 'stop'**。
 *
 * 业务后果：`finish_reason='length'` 说明模型确实在工作、只是输出没写完，
 * 调用方应走降级（存原文 / 原序返回 / 落运行记录），而不是重试同一请求；
 * 此前只有自部署分支识别它，线上会把残缺 JSON 当解析失败静默降级。
 */

/** openai 协议写 `finish_reason`，部分包装层写 `finishReason` */
const FINISH_REASON_KEYS = ['finish_reason', 'finishReason'] as const;

/** 从响应对象里读结束原因；不存在或不是非空字符串都返回 undefined */
export function readFinishReason(source: unknown): string | undefined {
  if (typeof source !== 'object' || source === null) return undefined;
  const record = source as Record<string, unknown>;
  for (const key of FINISH_REASON_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/** 截断即抛：调用方按 `LlmOutputTruncatedError` 走降级 */
export function assertNotTruncated(
  instanceId: string,
  finishReason: string | undefined,
  contentChars: number,
): void {
  if (finishReason === 'length') {
    throw new LlmOutputTruncatedError(instanceId, contentChars);
  }
}

/** 近似字符数，仅用于截断错误里报「截断时有多大」 */
export function jsonCharsOf(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

/** 取出业务 JSON（实现方必须返回 `{data, finishReason}`） */
export function llmOutcomeData(
  outcome: { data?: unknown } | null | undefined,
): Record<string, unknown> {
  const data: unknown = outcome?.data;
  if (typeof data !== 'object' || data === null) return {};
  return data as Record<string, unknown>;
}

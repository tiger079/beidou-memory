/**
 * AI 接入层抽象（v1.29.0）：业务代码只依赖本文件的两个 Provider 接口，
 * 不直接 import 托管平台 SDK 或任何第三方模型 HTTP 客户端。
 *
 * 实现切换：环境变量 AI_PROVIDER
 * - 未设置 / 'hosted'（默认）：托管平台实现（CapabilityService 插件 + rds_ai 嵌入）
 * - 'openai-compat'：OpenAI 兼容 HTTP 实现（自部署 docker 分支用，
 *   支持任何兼容 /chat/completions 与 /embeddings 协议的服务，如 vLLM/Ollama）
 *
 * 本仓库只带 OpenAI 兼容实现（openai-compat-llm.provider.ts /
 * openai-compat-embedding.provider.ts）；提示词/模型参数单点来自 server/capabilities/*.json。
 */

export type AiProviderKind = 'hosted' | 'openai-compat';

/** 注入 token：LLM JSON 任务通道 */
export const LLM_JSON_PROVIDER = 'LLM_JSON_PROVIDER';
/** 注入 token：文本嵌入通道 */
export const EMBEDDING_PROVIDER = 'EMBEDDING_PROVIDER';

export interface LlmJsonProvider {
  readonly kind: AiProviderKind;
  /**
   * 执行一次「文本 → JSON 对象」LLM 任务。
   * instanceId 对应 server/capabilities/<instanceId>.json 的任务配置；
   * actionKey 目前仅 'textToJson'（平台通知等非 LLM 能力不在此接口范围）。
   * 返回解析后的 JSON **与模型侧结束原因**；实现方负责传输错误抛出，
   * 由调用侧处理重试与降级。
   */
  call(
    instanceId: string,
    actionKey: string,
    input: Record<string, unknown>,
  ): Promise<LlmCallOutcome>;
}

/**
 * 一次 LLM 调用的结果（v1.57.3）。
 *
 * 为什么把 `finishReason` 放进契约而不是只放在 openai-compat 内部：
 * 「输出被 max_tokens 截断 → 残缺 JSON → 被当成解析失败静默降级」是**共享层**
 * 的业务问题，不能只修自部署那条路。两条通道都返回该字段，
 * 由 `llm-truncation.ts` 统一判定，托管分支才不会漏。
 */
export interface LlmCallOutcome {
  /** 解析后的业务 JSON */
  data: Record<string, unknown>;
  /**
   * 模型侧结束原因（openai 协议 `finish_reason`）。
   * 平台插件通道不透传时必须显式返回 `undefined`，**不得假装 'stop'**。
   */
  finishReason?: string;
}

/**
 * LLM 输出被 max_tokens 截断（openai 协议 finish_reason='length'）。
 * 与「传输失败/超时」区分开：截断说明模型确实在工作，只是输出没写完，
 * 调用方应走降级（存原文/原序/落运行记录）而不是重试同一请求。
 */
export class LlmOutputTruncatedError extends Error {
  constructor(
    readonly instanceId: string,
    readonly contentChars: number,
  ) {
    super(
      `LLM 输出被截断（${instanceId}，finish_reason=length，${contentChars} 字符）`,
    );
    this.name = 'LlmOutputTruncatedError';
  }
}

export interface EmbeddingProvider {
  readonly kind: AiProviderKind;
  /** 单文本嵌入；失败或空返回 null，不抛业务阻断异常 */
  embedText(text: string): Promise<number[] | null>;
  /** 批量嵌入；结果与入参等长同序，单项失败为 null */
  embedTexts(texts: string[]): Promise<(number[] | null)[]>;
}

/** 本仓库只带 OpenAI 兼容实现：`AI_PROVIDER` 无论设不设都解析为 `openai-compat` */
export function resolveAiProviderKind(): AiProviderKind {
  return 'openai-compat';
}

import { Logger } from '@nestjs/common';
import axios from 'axios';
import {
  getCapabilityConfig,
  type CapabilityJsonStructureField,
} from './capabilities-config';
import { getOpenAiCompatChatConfig } from './openai-compat.config';
import { llmTransportTimeoutMs } from './llm-timeout';
import { assertNotTruncated, readFinishReason } from './llm-truncation';
import {
  type AiProviderKind,
  type LlmCallOutcome,
  type LlmJsonProvider,
} from './ai-providers.types';

/**
 * OpenAI 兼容实现：提示词与模型参数取自 server/capabilities/<instanceId>.json
 * （与平台插件实例同源），经 LLM_BASE_URL/chat/completions 调用。
 *
 * 环境变量：
 * - LLM_BASE_URL（必填，如 https://api.openai.com/v1 或自部署 vLLM/Ollama 地址）
 * - LLM_API_KEY（可选；留空 = 不带鉴权头，适配无鉴权的自部署 vLLM/Ollama）
 * - LLM_CHAT_MODEL（必填）
 * - LLM_TIMEOUT_MS（可选，默认 120000）
 */

function renderTemplate(
  template: string,
  input: Record<string, unknown>,
): string {
  const usedKeys = new Set<string>();
  let rendered = template.replace(
    /\{\{input\.([a-zA-Z0-9_]+)\}\}/gu,
    (_match: string, key: string) => {
      const value: unknown = input[key];
      usedKeys.add(key);
      return typeof value === 'string' ? value : String(value ?? '');
    },
  );
  rendered = rendered.replace(/\{\{input\.[a-zA-Z0-9_]+\}\}/gu, '');
  const extras: string[] = [];
  for (const [key, value] of Object.entries(input)) {
    if (usedKeys.has(key)) continue;
    extras.push(`【${key}】\n${typeof value === 'string' ? value : String(value ?? '')}`);
  }
  return extras.length > 0 ? `${rendered}\n\n${extras.join('\n\n')}` : rendered;
}

function buildJsonContract(
  structure: CapabilityJsonStructureField[],
): string {
  const lines: string[] = [
    '你必须只输出一个合法 JSON 对象，禁止输出 markdown 代码块标记、注释或任何额外文字。',
  ];
  if (structure.length > 0) {
    lines.push('JSON 字段要求如下：');
    for (const field of structure) {
      lines.push(
        `- ${field.name}（${field.paramType}）：${field.paramDescription}`,
      );
    }
  }
  return lines.join('\n');
}

function parseJsonLoose(content: string): Record<string, unknown> {
  let text = content.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/u);
  if (fence && fence[1]) {
    text = fence[1].trim();
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    text = text.slice(start, end + 1);
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // 落入下方统一报错
  }
  throw new Error(
    `openai-compat 响应不是合法 JSON：${content.slice(0, 200)}`,
  );
}

export class OpenAiCompatLlmProvider implements LlmJsonProvider {
  readonly kind: AiProviderKind = 'openai-compat';
  private readonly logger = new Logger(OpenAiCompatLlmProvider.name);

  async call(
    instanceId: string,
    actionKey: string,
    input: Record<string, unknown>,
  ): Promise<LlmCallOutcome> {
    if (actionKey !== 'textToJson') {
      throw new Error(
        `openai-compat 模式不支持 ${instanceId}.${actionKey}：非 LLM 能力（如平台通知）需在自部署分支另行实现`,
      );
    }
    const config = getCapabilityConfig(instanceId);
    const { baseUrl, apiKey, model, timeoutMs } =
      getOpenAiCompatChatConfig();
    const headers: Record<string, string> = {};
    if (apiKey.length > 0) headers.Authorization = `Bearer ${apiKey}`;
    const response = await axios.post(
      `${baseUrl}/chat/completions`,
      {
        model,
        messages: [
          {
            role: 'system',
            content: buildJsonContract(config.formValue.jsonStructure ?? []),
          },
          {
            role: 'user',
            content: renderTemplate(config.formValue.prompt, input),
          },
        ],
        temperature: config.formValue.modelParams?.temperature ?? 0.5,
        max_tokens: config.formValue.modelParams?.maxTokens ?? 8192,
      },
      {
        headers,
        // 传输超时不得短于逻辑超时（LLM_CALL_TIMEOUT_*），否则长任务会被 axios 先断
        timeout: llmTransportTimeoutMs(instanceId, timeoutMs, 'openai-compat'),
      },
    );
    const choice: Record<string, unknown> | undefined =
      response.data?.choices?.[0];
    const content: unknown = choice?.message
      ? (choice.message as Record<string, unknown>).content
      : undefined;
    const finishReason: string | undefined = readFinishReason(choice);
    // 截断优先判定：截断时 content 即使非空也是残缺 JSON，解析只会得到误导性报错
    assertNotTruncated(
      instanceId,
      finishReason,
      typeof content === 'string' ? content.length : 0,
    );
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new Error(
        `openai-compat 响应缺少内容：${instanceId}（finish_reason=${String(finishReason)}）`,
      );
    }
    this.logger.debug(
      `${instanceId} openai-compat 调用完成（finish_reason=${String(finishReason)}）`,
    );
    return { data: parseJsonLoose(content), finishReason };
  }
}

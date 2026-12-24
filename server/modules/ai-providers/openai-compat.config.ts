import { readIntEnv, requireEnv } from '@server/common/utils/env';

/** LLM_TIMEOUT_MS 缺省值 */
const DEFAULT_TIMEOUT_MS = 120_000;
/** LLM_EMBED_BATCH 缺省值 */
const DEFAULT_EMBED_BATCH = 32;
/** LLM_EMBED_DIMS 缺省值（与 vector(1024) 列一致） */
const DEFAULT_EMBED_DIMS = 1024;

export interface OpenAiCompatChatConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

export interface OpenAiCompatEmbeddingConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  batch: number;
  dims: number;
  timeoutMs: number;
}

function baseUrlOf(): string {
  return requireEnv('LLM_BASE_URL').replace(/\/+$/u, '');
}

function optionalEnv(key: string): string {
  return (process.env[key] ?? '').trim();
}

/** 嵌入服务缺省与对话服务同一个服务；显式配置时优先使用独立服务。 */
function embeddingBaseUrlOf(): string {
  return (optionalEnv('LLM_EMBED_BASE_URL') || baseUrlOf()).replace(/\/+$/u, '');
}

function embeddingApiKeyOf(): string {
  return optionalEnv('LLM_EMBED_API_KEY') || optionalEnv('LLM_API_KEY');
}

/** 每次调用现读：地址/模型缺必填仍在调用期抛错；key 可空（无鉴权 vLLM/Ollama） */
export function getOpenAiCompatChatConfig(): OpenAiCompatChatConfig {
  return {
    baseUrl: baseUrlOf(),
    apiKey: optionalEnv('LLM_API_KEY'),
    model: requireEnv('LLM_CHAT_MODEL'),
    timeoutMs: readIntEnv('LLM_TIMEOUT_MS', DEFAULT_TIMEOUT_MS),
  };
}

export function getOpenAiCompatEmbeddingConfig(): OpenAiCompatEmbeddingConfig {
  return {
    baseUrl: embeddingBaseUrlOf(),
    apiKey: embeddingApiKeyOf(),
    model: requireEnv('LLM_EMBED_MODEL'),
    batch: readIntEnv('LLM_EMBED_BATCH', DEFAULT_EMBED_BATCH),
    dims: readIntEnv('LLM_EMBED_DIMS', DEFAULT_EMBED_DIMS),
    timeoutMs: readIntEnv('LLM_TIMEOUT_MS', DEFAULT_TIMEOUT_MS),
  };
}

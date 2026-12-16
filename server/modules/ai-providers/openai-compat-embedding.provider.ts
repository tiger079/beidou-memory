import { Logger } from '@nestjs/common';
import axios from 'axios';
import type {
  AiProviderKind,
  EmbeddingProvider,
} from './ai-providers.types';
import { getOpenAiCompatEmbeddingConfig } from './openai-compat.config';

/**
 * OpenAI 兼容嵌入实现：POST LLM_EMBED_BASE_URL/embeddings（缺省回落 LLM_BASE_URL）。
 *
 * 环境变量：
 * - LLM_EMBED_BASE_URL / LLM_EMBED_API_KEY（可选，缺省回落 LLM_BASE_URL / LLM_API_KEY）
 * - LLM_EMBED_MODEL（必填）
 * - LLM_EMBED_BATCH（可选，单次请求文本数，默认 32）
 * - LLM_EMBED_DIMS（可选，默认 1024；与 vector 列维度不符的向量置 null 并告警）
 *
 * 注意：三张记忆网络表的 embedding 列为 vector(1024)，自部署分支若换用其他
 * 维度模型，需同步调整列定义与 HNSW 索引。
 */

export class OpenAiCompatEmbeddingProvider implements EmbeddingProvider {
  readonly kind: AiProviderKind = 'openai-compat';
  private readonly logger = new Logger(OpenAiCompatEmbeddingProvider.name);
  private dimsWarned = false;

  async embedText(text: string): Promise<number[] | null> {
    const [first] = await this.embedTexts([text]);
    return first ?? null;
  }

  async embedTexts(texts: string[]): Promise<(number[] | null)[]> {
    if (texts.length === 0) return [];
    const { baseUrl, apiKey, model, batch, dims, timeoutMs } =
      getOpenAiCompatEmbeddingConfig();
    const headers: Record<string, string> = {};
    if (apiKey.length > 0) headers.Authorization = `Bearer ${apiKey}`;
    const results: (number[] | null)[] = new Array(texts.length).fill(null);
    for (let offset = 0; offset < texts.length; offset += batch) {
      const chunk = texts.slice(offset, offset + batch);
      const response = await axios.post(
        `${baseUrl}/embeddings`,
        { model, input: chunk },
        {
          headers,
          timeout: timeoutMs,
        },
      );
      const data: unknown = response.data?.data;
      if (!Array.isArray(data)) {
        throw new Error('openai-compat embeddings 响应缺少 data 数组');
      }
      for (const item of data) {
        const record = item as {
          index?: unknown;
          embedding?: unknown;
        };
        const index =
          typeof record.index === 'number' ? record.index : undefined;
        const target = index !== undefined ? offset + index : -1;
        if (target < 0 || target >= texts.length) continue;
        if (!Array.isArray(record.embedding)) continue;
        const vector = record.embedding.filter(
          (value: unknown): value is number => typeof value === 'number',
        );
        if (vector.length !== dims) {
          if (!this.dimsWarned) {
            this.dimsWarned = true;
            this.logger.warn(
              `嵌入维度 ${vector.length} 与 LLM_EMBED_DIMS=${dims} 不符，该向量已丢弃（请检查模型或列定义）`,
            );
          }
          continue;
        }
        results[target] = vector;
      }
    }
    return results;
  }
}

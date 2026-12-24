import { Module } from '@nestjs/common';
import {
  EMBEDDING_PROVIDER,
  LLM_JSON_PROVIDER,
  type EmbeddingProvider,
  type LlmJsonProvider,
} from './ai-providers.types';
import { OpenAiCompatEmbeddingProvider } from './openai-compat-embedding.provider';
import { OpenAiCompatLlmProvider } from './openai-compat-llm.provider';

import { EmbeddingHelperService } from './embedding-helper.service';

/**
 * AI 接入层模块：LLM 与嵌入统一走 OpenAI 兼容实现（`openai-compat`）。
 */
@Module({
  providers: [
    {
      provide: LLM_JSON_PROVIDER,
      useFactory: (): LlmJsonProvider => new OpenAiCompatLlmProvider(),
    },
    {
      provide: EMBEDDING_PROVIDER,
      useFactory: (): EmbeddingProvider => new OpenAiCompatEmbeddingProvider(),
    },
    EmbeddingHelperService,
  ],
  exports: [LLM_JSON_PROVIDER, EMBEDDING_PROVIDER, EmbeddingHelperService],
})
export class AiProvidersModule {}

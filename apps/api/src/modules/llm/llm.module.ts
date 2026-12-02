import { Global, Inject, Injectable, Logger, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { Env } from '../../config/env';
import { EMBEDDING_PROVIDER, LLM_PROVIDER, RERANKER, type Reranker } from './llm.types';
import { OpenAiCompatibleEmbeddings } from './openai-compatible.embeddings';
import { OpenAiCompatibleLlm } from './openai-compatible.llm';
import { PassthroughReranker, TransformersReranker } from './rerankers';

/** The configured chat model, or another model on the same server (eval bake-offs pass `model`). */
export function createLlm(config: ConfigService<Env, true>, model?: string): OpenAiCompatibleLlm {
  return new OpenAiCompatibleLlm(
    new OpenAI({
      baseURL: config.get('LLM_BASE_URL', { infer: true }),
      apiKey: config.get('LLM_API_KEY', { infer: true }),
      maxRetries: 1,
    }),
    model ?? config.get('LLM_MODEL', { infer: true }),
    config.get('LLM_TIMEOUT_MS', { infer: true }),
    config.get('LLM_EXTRA_BODY', { infer: true }),
  );
}

/** Starts loading the reranker model at boot so the first question doesn't wait for a download. */
@Injectable()
class RerankerWarmUp implements OnApplicationBootstrap {
  constructor(@Inject(RERANKER) private readonly reranker: Reranker) {}

  onApplicationBootstrap(): void {
    if (this.reranker instanceof TransformersReranker) this.reranker.warmUp();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: LLM_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => createLlm(config),
    },
    {
      provide: EMBEDDING_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new OpenAiCompatibleEmbeddings(
          new OpenAI({
            baseURL: config.get('EMBEDDING_BASE_URL', { infer: true }),
            apiKey: config.get('EMBEDDING_API_KEY', { infer: true }),
            maxRetries: 1,
          }),
          config.get('EMBEDDING_MODEL', { infer: true }),
          config.get('EMBEDDING_DIM', { infer: true }),
        ),
    },
    {
      provide: RERANKER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        if (config.get('RERANKER_PROVIDER', { infer: true }) === 'passthrough') {
          new Logger('LlmModule').warn('Using passthrough reranker: confidence scores are not meaningful.');
          return new PassthroughReranker();
        }
        return new TransformersReranker(
          config.get('RERANKER_MODEL', { infer: true }),
          config.get('RERANKER_MAX_WAIT_MS', { infer: true }),
        );
      },
    },
    RerankerWarmUp,
  ],
  exports: [LLM_PROVIDER, EMBEDDING_PROVIDER, RERANKER],
})
export class LlmModule {}

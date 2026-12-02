import type { ZodType, ZodTypeDef } from 'zod';

export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface GenerateOptions {
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface JsonOptions extends GenerateOptions {
  /** Short identifier for the schema, sent to the server and used in errors. */
  schemaName: string;
}

/**
 * Provider-agnostic text generation (PRD AI-11). Prompts, retrieval and evaluation depend
 * only on this interface, so the model or serving stack can change without touching them.
 */
export interface LlmProvider {
  readonly modelId: string;
  complete(messages: ChatMessage[], options?: GenerateOptions): Promise<string>;
  stream(messages: ChatMessage[], options?: GenerateOptions): AsyncIterable<string>;
  /** Schema-constrained output, validated with Zod and retried once with the validation error. */
  json<T>(messages: ChatMessage[], schema: ZodType<T, ZodTypeDef, unknown>, options: JsonOptions): Promise<T>;
  ping(): Promise<boolean>;
}

export interface EmbeddingProvider {
  readonly modelId: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
  ping(): Promise<boolean>;
}

export interface Reranker {
  readonly modelId: string;
  /** Relevance score in [0, 1] for each document, in input order. */
  rerank(query: string, documents: string[]): Promise<number[]>;
}

export class LlmOutputError extends Error {
  constructor(
    readonly schemaName: string,
    readonly detail: string,
  ) {
    super(`Model output did not match schema "${schemaName}": ${detail}`);
    this.name = 'LlmOutputError';
  }
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');
export const RERANKER = Symbol('RERANKER');

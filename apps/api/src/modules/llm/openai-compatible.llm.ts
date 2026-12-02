import type OpenAI from 'openai';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ZodType, ZodTypeDef } from 'zod';
import {
  LlmOutputError,
  type ChatMessage,
  type GenerateOptions,
  type JsonOptions,
  type LlmProvider,
} from './llm.types';
import { stripThinking, ThinkTagFilter } from './think-filter';

/**
 * Passing a generic ZodType<T> straight to zodToJsonSchema makes tsc compare it structurally
 * against the library's own zod types and run out of memory. Widen it first.
 */
type ZodToJsonSchemaInput = Parameters<typeof zodToJsonSchema>[0];

/** Works with any OpenAI-compatible server: Ollama in dev, vLLM in production. */
export class OpenAiCompatibleLlm implements LlmProvider {
  constructor(
    private readonly client: OpenAI,
    readonly modelId: string,
    private readonly timeoutMs: number,
    /** Server-specific request fields from LLM_EXTRA_BODY (e.g. turning off a model's thinking mode). */
    private readonly extraBody: Record<string, unknown> = {},
  ) {}

  async complete(messages: ChatMessage[], options: GenerateOptions = {}): Promise<string> {
    const res = await this.client.chat.completions.create(
      {
        ...this.extraBody,
        model: this.modelId,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens,
      },
      { signal: options.signal, timeout: this.timeoutMs },
    );
    return stripThinking(res.choices[0]?.message?.content ?? '');
  }

  async *stream(messages: ChatMessage[], options: GenerateOptions = {}): AsyncIterable<string> {
    const stream = await this.client.chat.completions.create(
      {
        ...this.extraBody,
        model: this.modelId,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens,
        stream: true,
      },
      { signal: options.signal, timeout: this.timeoutMs },
    );
    const filter = new ThinkTagFilter();
    for await (const chunk of stream) {
      const text = filter.push(chunk.choices[0]?.delta?.content ?? '');
      if (text) yield text;
    }
    const rest = filter.flush();
    if (rest) yield rest;
  }

  async json<T>(
    messages: ChatMessage[],
    schema: ZodType<T, ZodTypeDef, unknown>,
    options: JsonOptions,
  ): Promise<T> {
    const jsonSchema = zodToJsonSchema(schema as unknown as ZodToJsonSchemaInput, {
      $refStrategy: 'none',
    }) as Record<string, unknown>;
    delete jsonSchema.$schema;

    let conversation = messages;
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await this.client.chat.completions.create(
        {
          ...this.extraBody,
          model: this.modelId,
          messages: conversation,
          temperature: options.temperature ?? 0,
          max_tokens: options.maxTokens,
          response_format: {
            type: 'json_schema',
            json_schema: { name: options.schemaName, schema: jsonSchema },
          },
        },
        { signal: options.signal, timeout: this.timeoutMs },
      );
      const raw = stripThinking(res.choices[0]?.message?.content ?? '');

      const parsed = parseJson(raw);
      if (parsed.ok) {
        const result = schema.safeParse(parsed.value);
        if (result.success) return result.data;
        lastError = result.error.issues
          .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
          .join('; ');
      } else {
        lastError = 'response was not valid JSON';
      }

      conversation = [
        ...messages,
        { role: 'assistant', content: raw },
        {
          role: 'user',
          content: `Your last reply was invalid (${lastError}). Reply again with only a JSON object that matches the schema.`,
        },
      ];
    }
    throw new LlmOutputError(options.schemaName, lastError);
  }

  /** Up only if the server answers and serves the configured model (Ollama lists untagged names as ":latest"). */
  async ping(): Promise<boolean> {
    try {
      const models = await this.client.models.list({ timeout: 2_000, maxRetries: 0 });
      const wanted = new Set([this.modelId, `${this.modelId}:latest`]);
      return models.data.some((m) => wanted.has(m.id));
    } catch {
      return false;
    }
  }
}

function parseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  // Some models wrap JSON in a markdown fence even when asked not to.
  const text = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

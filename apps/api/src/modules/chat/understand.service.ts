import { Inject, Injectable, Logger } from '@nestjs/common';
import { buildUnderstandMessages, toUnderstanding, UnderstandOutputSchema, type Turn, type Understanding } from '../../prompts/understand';
import { LLM_PROVIDER, type LlmProvider } from '../llm/llm.types';

export type UnderstandResult = { ok: true; value: Understanding } | { ok: false; value: Understanding; error: string };

/** One structured call: intent, topic, sensitivity, and the question rewritten to stand alone (PRD AI-06). */
@Injectable()
export class UnderstandService {
  private readonly logger = new Logger(UnderstandService.name);

  constructor(@Inject(LLM_PROVIDER) private readonly llm: LlmProvider) {}

  async run(history: Turn[], message: string, signal?: AbortSignal, llm: LlmProvider = this.llm): Promise<UnderstandResult> {
    try {
      const output = await llm.json(buildUnderstandMessages(history, message), UnderstandOutputSchema, {
        schemaName: 'understand',
        maxTokens: 250,
        temperature: 0,
        signal,
      });
      return { ok: true, value: toUnderstanding(output, message) };
    } catch (err) {
      if (signal?.aborted) throw err;
      const error = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Understand step failed, continuing without it: ${error}`);
      // Without the model we can still search, but we won't generate an answer.
      return {
        ok: false,
        error,
        value: { intent: 'policy_question', topic: 'other', standaloneQuestion: message, sensitivity: 0, sensitiveCategory: null },
      };
    }
  }
}

import type { ZodType, ZodTypeDef } from 'zod';
import type { UnderstandOutput } from '../../src/prompts/understand';
import type { ChatMessage, GenerateOptions, JsonOptions, LlmProvider } from '../../src/modules/llm/llm.types';

export type LlmCall = { kind: 'json' | 'stream'; prompt: string };

/**
 * A deterministic stand-in for the chat model. Understanding is rule-based; answers repeat the
 * first sentence of excerpt C1 with its marker, so they always pass grounding unless a test asks
 * otherwise with a keyword in the question:
 *   NOANSWER → replies NO_ANSWER; VERIFY-FAIL → states a number no excerpt contains.
 */
export class ScriptedLlm implements LlmProvider {
  readonly modelId = 'scripted';
  readonly calls: LlmCall[] = [];
  failing = false;

  async json<T>(messages: ChatMessage[], schema: ZodType<T, ZodTypeDef, unknown>, _options: JsonOptions): Promise<T> {
    const prompt = messages.map((m) => m.content).join('\n');
    this.calls.push({ kind: 'json', prompt });
    if (this.failing) throw new Error('model offline');
    const latest = prompt.split('Latest message:\n')[1]?.trim() ?? '';
    return schema.parse(this.understand(latest, prompt));
  }

  async *stream(messages: ChatMessage[], _options?: GenerateOptions): AsyncIterable<string> {
    const prompt = messages.map((m) => m.content).join('\n');
    this.calls.push({ kind: 'stream', prompt });
    if (this.failing) throw new Error('model offline');
    // Read excerpts from the user message only: the system prompt also contains an example marker.
    for (const piece of this.answer(messages.at(-1)?.content ?? '').split(/(?<= )/)) yield piece;
  }

  async complete(): Promise<string> {
    throw new Error('not used');
  }

  async ping(): Promise<boolean> {
    return !this.failing;
  }

  private understand(latest: string, prompt: string): UnderstandOutput {
    const base: UnderstandOutput = { intent: 'policy_question', topic: 'leave', standaloneQuestion: latest, sensitiveCategory: 'none', describesOwnSituation: false };
    if (/talk to a (?:person|human)/i.test(latest)) return { ...base, intent: 'request_human' };
    if (/^(?:hi|hello|thanks)\b/i.test(latest)) return { ...base, intent: 'smalltalk', topic: 'other' };
    if (/\b(?:poem|cricket)\b/i.test(latest)) return { ...base, intent: 'off_topic', topic: 'other' };
    if (/pregnant and scared/i.test(latest)) return { ...base, sensitiveCategory: 'health', describesOwnSituation: true };
    if (/what does the policy say about maternity/i.test(latest)) return { ...base, sensitiveCategory: 'health', describesOwnSituation: false };
    if (/^and\b/i.test(latest)) {
      // A follow-up: borrow the subject from the last employee turn in this conversation.
      const previous = [...prompt.matchAll(/^Employee: (.+)$/gm)].at(-1)?.[1];
      if (previous) return { ...base, standaloneQuestion: `${previous} ${latest}` };
    }
    return base;
  }

  private answer(prompt: string): string {
    const question = prompt.split('Question: ').at(-1) ?? '';
    if (question.includes('NOANSWER')) return 'NO_ANSWER';
    const c1 = /\[C1\][^\n]*\n([^\n]+)/.exec(prompt)?.[1] ?? '';
    const sentence = c1.split(/(?<=\.)\s/)[0] ?? c1;
    if (question.includes('VERIFY-FAIL')) return `You can take 99 days [C1].`;
    return `${sentence} [C1]`;
  }
}

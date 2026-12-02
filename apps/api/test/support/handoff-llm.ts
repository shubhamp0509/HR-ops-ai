import type { ZodType, ZodTypeDef } from 'zod';
import type { ChatMessage, GenerateOptions, JsonOptions } from '../../src/modules/llm/llm.types';
import { ScriptedLlm } from './scripted-llm';

export type HandoffCall = { task: 'summary' | 'draft'; prompt: string };

/**
 * The scripted chat model plus deterministic handoff summaries and HR reply drafts.
 * Summaries quote the first employee message; drafts repeat the first sentence of the first
 * excerpt with its marker, or a holding reply when no excerpt was given.
 */
export class HandoffLlm extends ScriptedLlm {
  readonly handoffCalls: HandoffCall[] = [];

  override async json<T>(messages: ChatMessage[], schema: ZodType<T, ZodTypeDef, unknown>, options: JsonOptions): Promise<T> {
    if (options.schemaName !== 'handoff_summary') return super.json(messages, schema, options);
    const prompt = messages.map((m) => m.content).join('\n');
    this.handoffCalls.push({ task: 'summary', prompt });
    if (this.failing) throw new Error('model offline');
    const reason = /Why it was handed to HR: (.+?)\.\n/.exec(prompt)?.[1] ?? 'unknown';
    const asked = /^Employee: (.+)$/m.exec(prompt)?.[1] ?? '';
    return schema.parse({ lines: [`- The employee wrote: ${asked}`, `Handed over because ${reason}.`, 'HR needs to reply in the chat.'] });
  }

  // The base class declares complete() without parameters (it never used it), so take them as rest args.
  override async complete(...args: unknown[]): Promise<string> {
    const [messages] = args as [ChatMessage[], GenerateOptions?];
    const prompt = messages.map((m) => m.content).join('\n');
    this.handoffCalls.push({ task: 'draft', prompt });
    if (this.failing) throw new Error('model offline');
    const excerpts = (messages.at(-1)?.content ?? '').split('Policy excerpts:\n')[1] ?? '';
    const first = /\[(C\d+)\][^\n]*\n([^\n]+)/.exec(excerpts);
    if (!first) return 'Hello, thank you for your patience. HR will check this and get back to you here.';
    const sentence = first[2]!.split(/(?<=\.)\s/)[0] ?? first[2]!;
    return `Hello, ${sentence} [${first[1]}]`;
  }
}

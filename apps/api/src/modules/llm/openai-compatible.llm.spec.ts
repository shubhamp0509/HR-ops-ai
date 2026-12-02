import type OpenAI from 'openai';
import { z } from 'zod';
import { OpenAiCompatibleLlm } from './openai-compatible.llm';
import { LlmOutputError } from './llm.types';

function fakeClient(replies: string[]) {
  const create = jest.fn(async () => ({ choices: [{ message: { content: replies.shift() ?? '' } }] }));
  const client = { chat: { completions: { create } } } as unknown as OpenAI;
  return { client, create };
}

const Schema = z.object({ topic: z.enum(['leave', 'payroll']), sensitivity: z.number().min(0).max(1) });
const messages = [{ role: 'user' as const, content: 'How many casual leaves do I get?' }];

describe('OpenAiCompatibleLlm.json', () => {
  it('returns parsed output and sends a JSON schema', async () => {
    const { client, create } = fakeClient(['{"topic":"leave","sensitivity":0.01}']);
    const llm = new OpenAiCompatibleLlm(client, 'test-model', 1000);

    await expect(llm.json(messages, Schema, { schemaName: 'understand' })).resolves.toEqual({
      topic: 'leave',
      sensitivity: 0.01,
    });
    const request = (create.mock.calls[0] as unknown[])[0] as { response_format: { json_schema: { name: string; schema: { properties: object } } } };
    expect(request.response_format.json_schema.name).toBe('understand');
    expect(Object.keys(request.response_format.json_schema.schema.properties)).toEqual(['topic', 'sensitivity']);
  });

  it('strips reasoning and code fences before parsing', async () => {
    const { client } = fakeClient(['<think>hmm</think>\n```json\n{"topic":"payroll","sensitivity":0}\n```']);
    const llm = new OpenAiCompatibleLlm(client, 'test-model', 1000);
    await expect(llm.json(messages, Schema, { schemaName: 'understand' })).resolves.toEqual({
      topic: 'payroll',
      sensitivity: 0,
    });
  });

  it('retries once with the validation error, then succeeds', async () => {
    const { client, create } = fakeClient(['{"topic":"holidays","sensitivity":0}', '{"topic":"leave","sensitivity":0}']);
    const llm = new OpenAiCompatibleLlm(client, 'test-model', 1000);

    await expect(llm.json(messages, Schema, { schemaName: 'understand' })).resolves.toEqual({
      topic: 'leave',
      sensitivity: 0,
    });
    expect(create).toHaveBeenCalledTimes(2);
    const retry = (create.mock.calls[1] as unknown[])[0] as { messages: { content: string }[] };
    expect(retry.messages.at(-1)?.content).toMatch(/topic/);
  });

  it('throws LlmOutputError after two invalid replies', async () => {
    const { client } = fakeClient(['not json', '{"topic":"leave"}']);
    const llm = new OpenAiCompatibleLlm(client, 'test-model', 1000);
    await expect(llm.json(messages, Schema, { schemaName: 'understand' })).rejects.toBeInstanceOf(LlmOutputError);
  });
});

describe('OpenAiCompatibleLlm extra body', () => {
  it('merges server-specific fields into every request without letting them override the model', async () => {
    const { client, create } = fakeClient(['{"topic":"leave","sensitivity":0}']);
    const llm = new OpenAiCompatibleLlm(client, 'qwen3:4b', 1000, { think: false, model: 'ignored' });
    await llm.json(messages, Schema, { schemaName: 'understand' });
    expect((create.mock.calls[0] as unknown[])[0]).toMatchObject({ think: false, model: 'qwen3:4b' });
  });
});

describe('OpenAiCompatibleLlm.ping', () => {
  const withModels = (ids: string[]) =>
    ({ models: { list: jest.fn(async () => ({ data: ids.map((id) => ({ id })) })) } }) as unknown as OpenAI;

  it('is up only when the configured model is served', async () => {
    await expect(new OpenAiCompatibleLlm(withModels(['bge-m3:latest']), 'qwen3:4b', 1000).ping()).resolves.toBe(false);
    await expect(new OpenAiCompatibleLlm(withModels(['qwen3:4b', 'bge-m3:latest']), 'qwen3:4b', 1000).ping()).resolves.toBe(true);
    await expect(new OpenAiCompatibleLlm(withModels(['bge-m3:latest']), 'bge-m3', 1000).ping()).resolves.toBe(true);
  });
});

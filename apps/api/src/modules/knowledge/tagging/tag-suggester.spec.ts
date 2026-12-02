import type { LlmProvider } from '../../llm/llm.types';
import { TagSuggester } from './tag-suggester';

const doc = { policyName: 'Leave Policy (Maharashtra)', text: 'Version 2026.1. Effective from 1 April 2026. Applies to permanent employees in Maharashtra.' };

function llmReturning(value: unknown | Error): LlmProvider {
  return {
    modelId: 'fake',
    complete: jest.fn(),
    stream: jest.fn(),
    ping: jest.fn(),
    json: jest.fn(async () => {
      if (value instanceof Error) throw value;
      return value;
    }),
  } as unknown as LlmProvider;
}

describe('TagSuggester', () => {
  it('sanitises model output and fills gaps from the heuristics', async () => {
    const suggester = new TagSuggester(
      llmReturning({
        versionLabel: null,
        effectiveFrom: 'April 2026',
        states: ['mh', 'XX'],
        grades: ['g3', 'Manager'],
        employmentTypes: ['Permanent', 'fixed-term', 'consultant'],
        minTenureMonths: -1,
        notes: 'Check carry-forward cap.',
      }),
    );
    await expect(suggester.suggest(doc)).resolves.toEqual({
      source: 'ai',
      versionLabel: '2026.1',
      effectiveFrom: '2026-04-01',
      appliesTo: { states: ['MH'], grades: ['G3'], employmentTypes: ['fixed_term', 'permanent'], minTenureMonths: null },
      notes: 'Check carry-forward cap.',
    });
  });

  it('falls back to heuristics when the model is down', async () => {
    const suggester = new TagSuggester(llmReturning(new Error('connect ECONNREFUSED')));
    const result = await suggester.suggest(doc);
    expect(result).toMatchObject({ source: 'heuristic', effectiveFrom: '2026-04-01', appliesTo: { states: ['MH'], employmentTypes: ['permanent'] } });
    expect(result.notes).toMatch(/AI tagger was unavailable/);
  });
});

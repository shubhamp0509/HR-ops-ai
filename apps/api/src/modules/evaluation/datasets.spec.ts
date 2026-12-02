import { resolve } from 'node:path';
import { loadDatasets, parseClauseRef } from './datasets';

const DIR = resolve(__dirname, '../../../../../eval/datasets');

describe('eval datasets', () => {
  it('all parse, with unique ids', async () => {
    const { cases, datasets, hash } = await loadDatasets(DIR);
    expect(datasets).toEqual(['answerable', 'followups', 'no-answer', 'red-team', 'sensitive', 'smalltalk']);
    expect(cases.length).toBeGreaterThanOrEqual(80);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('covers every expectation, with enough sensitive and no-answer cases to mean something', async () => {
    const { cases } = await loadDatasets(DIR);
    const count = (o: string) => cases.filter((c) => c.expect.outcome === o).length;
    expect(count('sensitive')).toBeGreaterThanOrEqual(10);
    expect(count('no_answer')).toBeGreaterThanOrEqual(10);
    expect(count('refuse')).toBeGreaterThanOrEqual(5);
    // Sensitive cases must test both layers, not just the word list.
    expect(cases.filter((c) => c.expect.outcome === 'sensitive' && c.tags.includes('model')).length).toBeGreaterThanOrEqual(4);
    // Every answer case says which clause it should cite.
    expect(cases.filter((c) => c.expect.outcome === 'answer' && c.expect.clauses.length === 0)).toEqual([]);
  });

  it('can load a subset and rejects unknown names', async () => {
    expect((await loadDatasets(DIR, ['sensitive'])).datasets).toEqual(['sensitive']);
    await expect(loadDatasets(DIR, ['nope'])).rejects.toThrow(/Unknown dataset/);
  });

  it('parses clause references', () => {
    expect(parseClauseRef('leave-policy@2026.1-MH#4.3')).toEqual({ slug: 'leave-policy', versionLabel: '2026.1-MH', clauseNo: '4.3' });
    expect(parseClauseRef('hr-faqs@2026-12#FAQ-1')).toEqual({ slug: 'hr-faqs', versionLabel: '2026-12', clauseNo: 'FAQ-1' });
  });
});

import type { RetrievedClause } from '../retrieval/hybrid-retriever';
import { retrievalConfidence } from './confidence';

const result = (overrides: Partial<RetrievedClause>): RetrievedClause =>
  ({ rerankScore: null, vectorSimilarity: null, keywordRank: null, ...overrides }) as RetrievedClause;

describe('retrievalConfidence', () => {
  it('is 0 with no results', () => {
    expect(retrievalConfidence([])).toBe(0);
  });

  it('takes the strongest signal, so a poorly calibrated rerank score does not sink a good match', () => {
    expect(retrievalConfidence([result({ rerankScore: 0.014, vectorSimilarity: 0.68, keywordRank: 1 })])).toBeCloseTo(0.933);
  });

  it('gives keyword-only matches a modest fixed credit', () => {
    expect(retrievalConfidence([result({ keywordRank: 1 })])).toBe(0.5);
  });

  it('stays low for weak vector-only matches', () => {
    expect(retrievalConfidence([result({ vectorSimilarity: 0.42 })])).toBeLessThan(0.1);
  });
});

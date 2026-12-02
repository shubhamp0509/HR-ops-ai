import type { RetrievedClause } from '../retrieval/hybrid-retriever';
import { NoAnswerGate, toSources, verifyAnswer, wordCount } from './answer-checks';

const clause = (text: string, overrides: Partial<RetrievedClause> = {}): RetrievedClause => ({
  clauseId: '11111111-1111-4111-8111-111111111111',
  versionId: '22222222-2222-4222-8222-222222222222',
  policyId: 'p',
  policyName: 'Leave Policy',
  versionLabel: '2026.1-MH',
  specificity: 1,
  clauseNo: '4.3',
  headingPath: 'Leave Policy — Maharashtra > 4. Earned leave > 4.3 Carry forward',
  text,
  page: null,
  score: 0.9,
  rerankScore: 0.9,
  vectorSimilarity: 0.7,
  fusedScore: 0.03,
  keywordRank: 1,
  vectorRank: 1,
  ...overrides,
});

const sources = toSources([
  clause('Unused earned leave of up to 45 days carries forward. Leave above 45 days lapses on 31 December.'),
  clause('Employees get 8 days of casual leave a year, credited on 1 January.', { clauseNo: '5.1', headingPath: 'Leave Policy > 5. Casual leave' }),
]);

describe('toSources', () => {
  it('numbers excerpts and builds citations with the last heading', () => {
    expect(sources.map((s) => [s.marker, s.heading, s.citation.clauseNo])).toEqual([
      ['C1', '4.3 Carry forward', '4.3'],
      ['C2', '5. Casual leave', '5.1'],
    ]);
  });
});

describe('verifyAnswer', () => {
  it('accepts a cited answer whose numbers come from the cited excerpts', () => {
    const result = verifyAnswer('You can carry forward up to 45 days of earned leave [C1]. Anything above that lapses on 31 December [C1].', sources);
    expect(result).toMatchObject({ ok: true, problems: [] });
    expect(result.cited.map((s) => s.marker)).toEqual(['C1']);
  });

  it('rejects answers without citations', () => {
    expect(verifyAnswer('You can carry forward 45 days.', sources).problems).toContain('The answer cites no policy excerpt.');
  });

  it('rejects citations to excerpts that were not given', () => {
    expect(verifyAnswer('Up to 45 days [C1][C7].', sources).problems).toEqual(['The answer cites excerpts it was not given: C7.']);
  });

  it('rejects numbers that are not in the cited excerpts, including calculated ones', () => {
    // 45 + 8 = 53 is "true" arithmetic but appears in no excerpt.
    expect(verifyAnswer('In total you have 53 days [C1][C2].', sources).problems).toEqual(['Numbers not found in the cited excerpts: 53.']);
    // 8 is in C2, but the answer only cites C1.
    expect(verifyAnswer('You get 8 days of casual leave [C1].', sources).ok).toBe(false);
  });

  it('treats formatting variants of a number as the same number', () => {
    const money = toSources([clause('The family floater sum insured is ₹5,00,000.')]);
    expect(verifyAnswer('Your cover is ₹500000 [C1].', money).ok).toBe(true);
  });
});

describe('NoAnswerGate', () => {
  const run = (chunks: string[]) => {
    const gate = new NoAnswerGate();
    const out = chunks.map((c) => gate.push(c)).join('') + gate.flush();
    return { out, noAnswer: gate.noAnswer };
  };

  it('swallows NO_ANSWER even when it arrives in pieces', () => {
    expect(run(['NO_', 'ANS', 'WER'])).toEqual({ out: '', noAnswer: true });
    expect(run([' NO_ANSWER\n'])).toEqual({ out: '', noAnswer: true });
  });

  it('passes a normal answer through unchanged once it is clearly not the sentinel', () => {
    expect(run(['No', ', you can', ' carry forward 45 days [C1].'])).toEqual({ out: 'No, you can carry forward 45 days [C1].', noAnswer: false });
    expect(run(['You ', 'get 8 days [C2].'])).toEqual({ out: 'You get 8 days [C2].', noAnswer: false });
  });

  it('treats an empty reply as no answer', () => {
    expect(run(['  '])).toEqual({ out: '', noAnswer: true });
  });
});

describe('wordCount', () => {
  it('ignores citation markers', () => {
    expect(wordCount('You get 8 days [C2].')).toBe(4);
  });
});

import { jaccard, wordSet } from './metrics.service';

describe('repeat-question similarity', () => {
  it('treats rewordings of the same question as a repeat and different questions as new', () => {
    const a = wordSet('How many days of earned leave can I carry forward?');
    expect(jaccard(a, wordSet('How many earned leave days can I carry forward to next year?'))).toBeGreaterThanOrEqual(0.6);
    expect(jaccard(a, wordSet('How many casual leaves do I get?'))).toBeLessThan(0.6);
    expect(jaccard(a, wordSet(null))).toBe(0);
  });
});

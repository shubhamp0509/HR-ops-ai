import { reciprocalRankFusion } from './rrf';

describe('reciprocalRankFusion', () => {
  it('rewards documents found by both searches', () => {
    const fused = reciprocalRankFusion([
      ['a', 'b', 'c'],
      ['c', 'a', 'd'],
    ]);
    const order = [...fused.entries()].sort((x, y) => y[1] - x[1]).map(([id]) => id);
    expect(order).toEqual(['a', 'c', 'b', 'd']);
    expect(fused.get('a')).toBeCloseTo(1 / 61 + 1 / 62);
  });

  it('handles empty lists', () => {
    expect(reciprocalRankFusion([[], []]).size).toBe(0);
  });
});

import { tenureInMonths } from './tenure';

describe('tenureInMonths', () => {
  const asOf = new Date(Date.UTC(2026, 11, 1)); // 2026-12-01

  it.each([
    ['2024-06-01', 30],
    ['2026-07-01', 5],
    ['2026-07-02', 4], // one day short of 5 full months
    ['2026-12-01', 0],
    ['2027-01-15', 0], // future joiner
  ])('%s -> %d months', (joinedOn, expected) => {
    expect(tenureInMonths(joinedOn, asOf)).toBe(expected);
  });
});

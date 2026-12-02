import { looksLikeTitle, matchClauseNumber } from './clause-number';

describe('matchClauseNumber', () => {
  it.each([
    ['4.2 Earned leave', '4.2', 'Earned leave'],
    ['4.2.1 Employees accrue leave monthly.', '4.2.1', 'Employees accrue leave monthly.'],
    ['5. Casual leave', '5', 'Casual leave'],
    ['5) Casual leave', '5', 'Casual leave'],
    ['4.2. Earned leave', '4.2', 'Earned leave'],
    ['Clause 7: Notice period', '7', 'Notice period'],
    ['Section 3.1 Scope', '3.1', 'Scope'],
  ])('recognises %s', (line, number, rest) => {
    expect(matchClauseNumber(line)).toEqual({ number, rest });
  });

  it.each(['18 days of earned leave per year', '1.5 days per month', '2026. The policy', '30 days notice', 'Employees get 4.5 days'])(
    'ignores quantities and prose: %s',
    (line) => {
      expect(matchClauseNumber(line)).toBeNull();
    },
  );
});

describe('looksLikeTitle', () => {
  it('separates titles from sentences', () => {
    expect(looksLikeTitle('Carry forward')).toBe(true);
    expect(looksLikeTitle('Unused leave of up to 45 days can be carried forward.')).toBe(false);
  });
});

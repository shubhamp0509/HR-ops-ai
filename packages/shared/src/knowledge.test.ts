import { describe, expect, it } from 'vitest';
import { ConfirmTagsRequestSchema, describeScope } from './knowledge';
import { stateName } from './geo';

describe('ConfirmTagsRequestSchema', () => {
  it('normalises state codes and grades', () => {
    const parsed = ConfirmTagsRequestSchema.parse({
      versionLabel: ' 2026.1 ',
      effectiveFrom: '2026-04-01',
      appliesTo: { states: ['mh'], grades: [' g3 '], employmentTypes: ['permanent'] },
    });
    expect(parsed.versionLabel).toBe('2026.1');
    expect(parsed.appliesTo).toEqual({ states: ['MH'], grades: ['G3'], employmentTypes: ['permanent'], minTenureMonths: null });
  });

  it('rejects unknown state codes and bad dates', () => {
    expect(() =>
      ConfirmTagsRequestSchema.parse({ versionLabel: 'v1', effectiveFrom: '2026-04-01', appliesTo: { states: ['XX'] } }),
    ).toThrow(/Unknown state code/);
    expect(() => ConfirmTagsRequestSchema.parse({ versionLabel: 'v1', effectiveFrom: '01/04/2026', appliesTo: {} })).toThrow();
  });
});

describe('describeScope', () => {
  it('summarises an empty scope as everyone', () => {
    expect(describeScope({ states: [], grades: [], employmentTypes: [], minTenureMonths: null })).toBe(
      'All states · All grades · All employee types',
    );
  });

  it('uses the state label function', () => {
    expect(
      describeScope({ states: ['MH'], grades: ['G3'], employmentTypes: ['fixed_term'], minTenureMonths: 6 }, stateName),
    ).toBe("Maharashtra · G3 · fixed-term · 6+ months' tenure");
  });
});

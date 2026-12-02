import { keepMostSpecific, specificity } from './specificity';

describe('specificity', () => {
  it('counts scoped dimensions', () => {
    expect(specificity({ states: [], grades: [], employmentTypes: [], minTenureMonths: null })).toBe(0);
    expect(specificity({ states: ['MH'], grades: ['G3'], employmentTypes: [], minTenureMonths: 6 })).toBe(3);
  });
});

describe('keepMostSpecific', () => {
  it('drops a general version when a more specific version of the same policy applies', () => {
    const candidates = [
      { id: 'national-4.3', policyId: 'leave', specificity: 0 },
      { id: 'mh-4.3', policyId: 'leave', specificity: 1 },
      { id: 'mh-5.1', policyId: 'leave', specificity: 1 },
      { id: 'travel-3.1', policyId: 'travel', specificity: 0 },
    ];
    expect(keepMostSpecific(candidates).map((c) => c.id)).toEqual(['mh-4.3', 'mh-5.1', 'travel-3.1']);
  });
});

import { findEffectiveDate, findScope, findVersionLabel, suggestFromText } from './tag-heuristics';

describe('findEffectiveDate', () => {
  it.each([
    ['This policy is effective from 1st April, 2026.', '2026-04-01'],
    ['Effective date: April 1, 2026', '2026-04-01'],
    ['w.e.f. 01/04/2026 all leave requests…', '2026-04-01'],
    ['comes into force on 2026-07-15', '2026-07-15'],
  ])('%s', (text, expected) => expect(findEffectiveDate(text)).toBe(expected));

  it('ignores dates not tied to an effective-date phrase, and impossible dates', () => {
    expect(findEffectiveDate('Leave year runs 1 January 2026 to 31 December 2026.')).toBeNull();
    expect(findEffectiveDate('Effective from 31/02/2026')).toBeNull();
  });
});

describe('findVersionLabel', () => {
  it('reads explicit versions', () => {
    expect(findVersionLabel('Version: 2026.1')).toBe('2026.1');
    expect(findVersionLabel('Leave Policy v2.1 (final)')).toBe('v2.1');
    expect(findVersionLabel('No version here, 18 days leave')).toBeNull();
  });
});

describe('findScope', () => {
  it('reads states, types and grade ranges from applicability sentences', () => {
    const text = 'Scope: This policy applies to permanent and fixed-term employees in grades G1 to G4 working in Maharashtra.';
    expect(findScope('Leave Policy', text)).toEqual({
      states: ['MH'],
      grades: ['G1', 'G2', 'G3', 'G4'],
      employmentTypes: ['fixed_term', 'permanent'],
      minTenureMonths: null,
    });
  });

  it('skips negated sentences and "all employees", and reads states from the title', () => {
    const text = 'This policy applies to all employees. It does not apply to interns or contract staff.';
    expect(findScope('Leave Policy (Karnataka)', text)).toEqual({ states: ['KA'], grades: [], employmentTypes: [], minTenureMonths: null });
  });

  it('ignores mentions outside applicability sentences', () => {
    expect(findScope('Travel Policy', 'Interns travel economy. Contract staff claim via vendor.').employmentTypes).toEqual([]);
  });
});

describe('suggestFromText', () => {
  it('labels its output as heuristic', () => {
    const s = suggestFromText({ policyName: 'Exit Policy', text: 'Version 3. Effective from 1 June 2026.' });
    expect(s).toMatchObject({ source: 'heuristic', versionLabel: '3', effectiveFrom: '2026-06-01' });
  });
});

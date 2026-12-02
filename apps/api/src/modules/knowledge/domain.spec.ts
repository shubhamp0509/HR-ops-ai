import {
  addDays,
  addMonths,
  cleanUploadName,
  nextVersionLabel,
  normalizeScope,
  sameScope,
  slugify,
  todayInIndia,
} from './domain';

describe('dates', () => {
  it('uses the Indian calendar date', () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in India.
    expect(todayInIndia(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });

  it('adds days and months across boundaries', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-01', 12)).toBe('2027-12-01');
  });
});

describe('scopes', () => {
  it('treats reordered, differently cased scopes as the same', () => {
    const a = { states: ['mh', 'KA'], grades: ['g3'], employmentTypes: ['permanent' as const], minTenureMonths: null };
    const b = { states: ['KA', 'MH'], grades: ['G3'], employmentTypes: ['permanent' as const], minTenureMonths: null };
    expect(sameScope(a, b)).toBe(true);
    expect(sameScope(a, { ...b, states: ['MH'] })).toBe(false);
    expect(normalizeScope(a).states).toEqual(['KA', 'MH']);
  });
});

describe('labels, slugs and file names', () => {
  it('picks the next free version label', () => {
    expect(nextVersionLabel([])).toBe('v1');
    expect(nextVersionLabel(['v1', 'v3'])).toBe('v4');
    expect(nextVersionLabel(['V2'])).toBe('v3');
  });

  it('slugifies names', () => {
    expect(slugify('Leave Policy (Maharashtra) – 2026')).toBe('leave-policy-maharashtra-2026');
    expect(slugify('***')).toBe('policy');
  });

  it('recovers UTF-8 upload names and strips paths and control characters', () => {
    expect(cleanUploadName(Buffer.from('नीति.pdf', 'utf8').toString('latin1'))).toBe('नीति.pdf');
    expect(cleanUploadName('C:\\Users\\me\\leave.pdf')).toBe('leave.pdf');
    expect(cleanUploadName('../../etc/passwd\u0000')).toBe('passwd');
  });
});

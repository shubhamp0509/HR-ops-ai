import type { AppliesTo } from '@hr/shared';

/** Today's calendar date in India (policies take effect on Indian dates). */
export function todayInIndia(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Adds months, clamping to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function normalizeScope(scope: AppliesTo): AppliesTo {
  const uniq = <T extends string>(values: T[]) => [...new Set(values.map((v) => v.trim()))].filter(Boolean).sort() as T[];
  return {
    states: uniq(scope.states.map((s) => s.toUpperCase())),
    grades: uniq(scope.grades.map((g) => g.toUpperCase())),
    employmentTypes: uniq(scope.employmentTypes),
    minTenureMonths: scope.minTenureMonths ?? null,
  };
}

/** Same audience: a new version with the same scope replaces the old one when published. */
export function sameScope(a: AppliesTo, b: AppliesTo): boolean {
  return JSON.stringify(normalizeScope(a)) === JSON.stringify(normalizeScope(b));
}

/** "v3" after v1, v2 (skips labels already taken, e.g. after a discard). */
export function nextVersionLabel(existing: string[]): string {
  const taken = new Set(existing.map((l) => l.toLowerCase()));
  let n = existing.length + 1;
  while (taken.has(`v${n}`)) n++;
  return `v${n}`;
}

export function slugify(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'policy'
  );
}

/** What gets embedded for a clause: the heading path gives the clause its context. */
export function embeddingText(clause: { headingPath: string; text: string }): string {
  return clause.headingPath ? `${clause.headingPath}\n\n${clause.text}` : clause.text;
}

/** Busboy decodes multipart file names as latin1; recover UTF-8 names like "छुट्टी नीति.pdf". */
export function cleanUploadName(name: string): string {
  let decoded = name;
  const asUtf8 = Buffer.from(name, 'latin1').toString('utf8');
  if (!asUtf8.includes('\uFFFD') && asUtf8 !== name) decoded = asUtf8;
  return (
    decoded
      .split(/[\\/]/)
      .pop()!
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 200) || 'upload'
  );
}

import { INDIAN_STATES, type EmploymentType, type TagSuggestion } from '@hr/shared';

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const EFFECTIVE = /\b(?:effective(?:\s+date)?|w\.?\s?e\.?\s?f\.?|with effect from|comes? into (?:force|effect))\b/gi;

const STATE_PATTERNS: [RegExp, string][] = [
  ...INDIAN_STATES.map(({ code, name }) => [new RegExp(`\\b${name.replace(/ /g, '\\s+')}\\b`, 'i'), code] as [RegExp, string]),
  [/\borissa\b/i, 'OD'],
  [/\bpondicherry\b/i, 'PY'],
  [/\bnew delhi\b|\bnct of delhi\b/i, 'DL'],
  [/\buttaranchal\b/i, 'UK'],
];

const TYPE_PATTERNS: [RegExp, EmploymentType][] = [
  [/\bpermanent\b/i, 'permanent'],
  [/\bcontract(?:ual)?\b/i, 'contract'],
  [/\bfixed[-\s]term\b/i, 'fixed_term'],
  [/\bintern(?:s|ship)?\b/i, 'intern'],
];

export function findEffectiveDate(text: string): string | null {
  for (const match of text.matchAll(EFFECTIVE)) {
    const window = text.slice(match.index! + match[0].length, match.index! + match[0].length + 60);
    const date = parseDate(window);
    if (date) return date;
  }
  return null;
}

function parseDate(text: string): string | null {
  const patterns: [RegExp, (m: RegExpExecArray) => [number, number, number]][] = [
    [new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?,?\\s+(\\d{4})`, 'i'), (m) => [+m[3]!, MONTHS[m[2]!.toLowerCase()]!, +m[1]!]],
    [new RegExp(`${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i'), (m) => [+m[3]!, MONTHS[m[1]!.toLowerCase()]!, +m[2]!]],
    [/(\d{4})-(\d{2})-(\d{2})/, (m) => [+m[1]!, +m[2]!, +m[3]!]],
    // Indian convention: DD/MM/YYYY
    [/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/, (m) => [+m[3]!, +m[2]!, +m[1]!]],
  ];
  for (const [re, pick] of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    const [y, mo, d] = pick(m);
    const date = new Date(Date.UTC(y, mo - 1, d));
    if (date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d) {
      return date.toISOString().slice(0, 10);
    }
  }
  return null;
}

export function findVersionLabel(text: string): string | null {
  const m = /\bversion\s*(?:no\.?|number)?\s*[:#-]?\s*(v?\d+(?:\.\d+){0,2})\b/i.exec(text) ?? /\b(v\d+(?:\.\d+){1,2})\b/i.exec(text);
  return m ? m[1]! : null;
}

/** Scope from sentences that talk about applicability, skipping negated ones ("does not apply to interns"). */
export function findScope(policyName: string, text: string): TagSuggestion['appliesTo'] {
  const head = text.slice(0, 4_000);
  const sentences = head.split(/(?<=[.!?])\s+|\n+/).filter((s) => /\b(appl(?:y|ies|icable)|scope|covers?|eligible)\b/i.test(s));
  const positive = sentences.filter((s) => !/\b(not|except|excluding|other than)\b/i.test(s));

  const states = new Set<string>();
  for (const source of [policyName, ...positive]) {
    for (const [re, code] of STATE_PATTERNS) if (re.test(source)) states.add(code);
  }

  const types = new Set<EmploymentType>();
  const grades = new Set<string>();
  for (const s of positive) {
    if (/\ball (?:employees|staff)\b/i.test(s)) continue;
    for (const [re, type] of TYPE_PATTERNS) if (re.test(s)) types.add(type);
    for (const m of s.matchAll(/\bG(\d{1,2})\s*(?:-|–|to)\s*G?(\d{1,2})\b/gi)) {
      for (let g = Number(m[1]); g <= Number(m[2]); g++) grades.add(`G${g}`);
    }
    for (const m of s.matchAll(/\bG(\d{1,2})\b(?!\s*(?:-|–|to|and above|\+))/gi)) grades.add(`G${Number(m[1])}`);
  }

  return {
    states: [...states].sort(),
    grades: [...grades].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))),
    employmentTypes: [...types].sort(),
    minTenureMonths: null,
  };
}

export function suggestFromText(input: { policyName: string; text: string }): TagSuggestion {
  return {
    source: 'heuristic',
    versionLabel: findVersionLabel(input.text.slice(0, 2_000)),
    effectiveFrom: findEffectiveDate(input.text.slice(0, 6_000)),
    appliesTo: findScope(input.policyName, input.text),
    notes: 'Found by scanning the document text. Check every field before confirming.',
  };
}

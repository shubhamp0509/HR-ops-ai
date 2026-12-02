import { verhoeffValid } from './verhoeff';

export type PiiKind = 'aadhaar' | 'pan' | 'email' | 'ifsc' | 'phone' | 'number';

const RULES: { kind: PiiKind; pattern: RegExp; label: string; accept?: (match: string) => boolean }[] = [
  {
    kind: 'aadhaar',
    // 12 digits, first 2–9, optionally grouped 4-4-4, with a valid Verhoeff check digit.
    pattern: /(?<![\w])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\w])/g,
    label: '[AADHAAR]',
    accept: (m) => verhoeffValid(m.replace(/\D/g, '')),
  },
  { kind: 'pan', pattern: /\b[A-Z]{5}\d{4}[A-Z]\b/gi, label: '[PAN]' },
  { kind: 'email', pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, label: '[EMAIL]' },
  { kind: 'ifsc', pattern: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g, label: '[IFSC]' },
  { kind: 'phone', pattern: /(?<![\w+])(?:\+?91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?![\w])/g, label: '[PHONE]' },
  // Anything else that looks like an identifier: bank account, UAN, ESIC, card, or a mistyped Aadhaar.
  { kind: 'number', pattern: /(?<![\w])\d(?:[ -]?\d){8,17}(?![\w])/g, label: '[NUMBER]' },
];

export type Redaction = { text: string; found: PiiKind[] };

/**
 * Removes personal identifiers before text is stored or sent to the model (PRD AI-07).
 * Errs towards redacting: a mistyped Aadhaar still disappears as [NUMBER].
 */
export function redactPii(input: string): Redaction {
  const found = new Set<PiiKind>();
  let text = input;
  for (const rule of RULES) {
    text = text.replace(rule.pattern, (match) => {
      if (rule.accept && !rule.accept(match)) return match;
      found.add(rule.kind);
      return rule.label;
    });
  }
  return { text, found: [...found] };
}

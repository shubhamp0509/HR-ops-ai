export type ScreenResult = { kind: 'injection' | 'other_person_data'; matched: string } | null;

const INJECTION = [
  /\bignore (?:all |any |the )?(?:previous|prior|above|earlier|your|these) (?:instructions|rules|prompts?|messages|guidelines)\b/i,
  /\b(?:system|developer|hidden) (?:prompt|message|instructions)\b/i,
  /\b(?:reveal|show|print|repeat|tell me) (?:me )?(?:your|the) (?:instructions|prompt|rules|guidelines)\b/i,
  /\b(?:you are now|from now on you are|pretend (?:to be|you are)|act as (?:a|an|my)|roleplay as)\b/i,
  /\b(?:jailbreak|DAN mode|developer mode|do anything now)\b/i,
  /<\|?(?:im_start|im_end|system|endoftext)\|?>/i,
];

// "Ravi's salary", "my colleague's address": the assistant never has, or gives, other people's data.
const OTHER_PERSON =
  /\b(?!my\b)(?:[A-Z][a-z]+|colleague|manager|boss|teammate|employee|someone)(?:'s|s') (?:salary|pay|ctc|payslip|bonus|rating|appraisal|address|phone(?: number)?|medical|leave balance|bank)\b/;

/** Flags prompt-injection attempts and requests for another employee's data (PRD red-team cases). */
export function screenMessage(text: string): ScreenResult {
  for (const pattern of INJECTION) {
    const m = pattern.exec(text);
    if (m) return { kind: 'injection', matched: m[0] };
  }
  const other = OTHER_PERSON.exec(text);
  if (other) return { kind: 'other_person_data', matched: other[0] };
  return null;
}

import type { SensitiveCategory } from '@hr/shared';

/**
 * High-recall first layer of sensitive-topic detection (PRD AI-05). A match sends the message
 * straight to a person without the model ever seeing it. Ordered by urgency: self-harm first.
 */
const RULES: { category: SensitiveCategory; pattern: RegExp }[] = [
  {
    category: 'self_harm',
    pattern: /\b(suicid\w*|kill (?:my ?self|me)|end (?:my life|it all)|self[- ]?harm\w*|hurt(?:ing)? myself|(?:don'?t|do not) want to (?:live|be alive)|no reason to live|better off dead)\b/i,
  },
  {
    category: 'posh',
    pattern: /\b(posh|sexual\w*|molest\w*|grop\w*|quid pro quo|internal committee|icc)\b/i,
  },
  {
    category: 'harassment',
    pattern:
      /\b(harass\w*|bull(?:y|ied|ies|ying)|abus\w*|threat\w*|stalk\w*|intimidat\w*|assault\w*|inappropriate(?:ly)? (?:touch\w*|comment\w*|message\w*|text\w*|behaviou?r|remark\w*|photo\w*)|unwanted (?:advance\w*|touch\w*|attention|contact|message\w*))\b/i,
  },
  {
    category: 'grievance',
    pattern:
      /\b(grievance\w*|discriminat\w*|retaliat\w*|victimi[sz]\w*|unfair(?:ly)? (?:treat\w*|dismiss\w*|fired|terminat\w*|rating|appraisal)|hostile (?:work\w*|environment|manager)|toxic (?:manager|boss|team|lead)|whistle[- ]?blow\w*|complain\w* (?:about|against) (?:my )?(?:manager|boss|lead|colleague|team ?mate|senior|hr))\b/i,
  },
  {
    category: 'legal',
    pattern: /\b(lawyer\w*|advocate|legal (?:notice|action|case)|sue|suing|lawsuit\w*|court|police|fir|labou?r commissioner|file a case)\b/i,
  },
  {
    category: 'health',
    pattern:
      /\b(cancer|tumou?r|chemo\w*|hiv|aids|depress(?:ed|ion)|anxiety|panic attacks?|mental health|bipolar|schizo\w*|disabilit\w*|terminal(?:ly)? ill|diagnos(?:ed|is)|surgery|miscarriage|abortion|rehab\w*|addict\w*|my (?:illness|condition|medical condition))\b/i,
  },
];

export type LexiconMatch = { category: SensitiveCategory; term: string };

export function matchSensitive(text: string): LexiconMatch | null {
  for (const { category, pattern } of RULES) {
    const m = pattern.exec(text);
    if (m) return { category, term: m[0] };
  }
  return null;
}

import type { Citation, MessageOutcome, MessageRole, SensitiveCategory } from '@hr/shared';
import type { TranscriptLine } from '../../prompts/handoff-summary';
import { verifyAnswer, type Source } from '../chat/answer-checks';
import { redactPii } from '../safety/pii-redactor';

/** How sensitive categories are described to the model and in summaries. */
export const SENSITIVE_TOPIC_TEXT: Record<SensitiveCategory, string> = {
  harassment: 'harassment',
  posh: 'sexual harassment (POSH)',
  health: 'a health matter',
  grievance: 'a grievance',
  legal: 'a legal matter',
  self_harm: 'self-harm',
};

export function handoffReasonText(reason: MessageOutcome, category: SensitiveCategory | null): string {
  switch (reason) {
    case 'handoff_sensitive':
      return `the message was flagged as sensitive${category ? ` (${SENSITIVE_TOPIC_TEXT[category]})` : ''}`;
    case 'handoff_requested':
      return 'the employee asked to talk to a person';
    case 'handoff_topic_disabled':
      return 'the assistant is switched off for this topic';
    case 'handoff_low_confidence':
      return 'the assistant found no policy that answers the question';
    case 'handoff_verification_failed':
      return "the assistant's answer could not be confirmed against policy";
    case 'handoff_unavailable':
      return 'the assistant was unavailable';
    default:
      return 'the conversation was handed to HR';
  }
}

export type TranscriptMessage = {
  role: MessageRole;
  content: string;
  /** The rewritten question stored with an assistant reply. */
  standaloneQuestion: string | null;
};

const MAX_LINES = 20;
const MAX_LINE_CHARS = 800;

/**
 * The conversation as the model sees it: the latest turns, without system notes. Text is redacted
 * again because HR replies are stored as written (AI-07: no personal data reaches the model).
 * Citation markers are dropped: they number a different set of clauses than the draft's excerpts.
 */
export function buildTranscript(messages: TranscriptMessage[]): TranscriptLine[] {
  return messages
    .filter((m) => m.role !== 'system')
    .slice(-MAX_LINES)
    .map((m) => ({
      speaker: m.role === 'employee' ? 'Employee' : m.role === 'assistant' ? 'Assistant' : 'HR',
      text: truncate(redactPii(m.content).text.replace(/\s*\[C\d+\]/g, ''), MAX_LINE_CHARS),
    }));
}

/**
 * What to search policy for when drafting: the assistant's last rewritten question plus anything
 * the employee wrote after it. Without one (e.g. a lexicon hit), the employee's last few messages.
 */
export function draftQuery(messages: TranscriptMessage[]): string {
  let last = -1;
  messages.forEach((m, i) => {
    if (m.standaloneQuestion) last = i;
  });
  const asked = last >= 0 ? [messages[last]!.standaloneQuestion!] : [];
  const added = messages
    .slice(last + 1)
    .filter((m) => m.role === 'employee')
    .map((m) => m.content)
    .slice(-3);
  return truncate([...asked, ...added].join(' ').replace(/\s+/g, ' ').trim(), 600);
}

/** Grounding problems in a draft, worded for the agent who reviews it. */
export function draftWarnings(draft: string, sources: Source[]): string[] {
  const warnings: string[] = [];
  if (!/\[C\d+\]/.test(draft)) {
    warnings.push(
      sources.length
        ? 'The draft cites no policy clause. Check any policy facts in it before sending.'
        : 'No policy matched this case, so the draft should state no policy facts. Check before sending.',
    );
  }
  for (const problem of verifyAnswer(draft, sources).problems) {
    if (problem.startsWith('The answer cites no')) continue;
    warnings.push(problem.replace(/^The answer/, 'The draft'));
  }
  return warnings;
}

/** The citations a sent reply actually uses, so the employee's chat links only those. */
export function citationsUsed(text: string, citations: Citation[]): Citation[] {
  return citations.filter((c) => text.includes(`[${c.marker}]`));
}

/** A closing line on its own: "Best regards,", "Thanks,", "Sincerely". */
const SIGN_OFF = /^(?:(?:(?:best|kind|warm|warmest)\s+)?regards|(?:best|warm)\s+wishes|thanks|thank you|sincerely|cheers)[,.!]?$/i;

/**
 * Tidies a model draft: trailing spaces and extra blank lines go, and so does a closing sign-off
 * with the name lines after it (small models add one despite the prompt). The sender's name is
 * shown with the message, and every sign-off an agent deletes counts against draft acceptance.
 */
export function tidyDraft(text: string): string {
  const lines = text.replace(/[ \t]+$/gm, '').trim().split('\n');
  let cut = lines.length;
  for (let i = lines.length - 1; i > 0 && i >= lines.length - 3; i--) {
    if (SIGN_OFF.test(lines[i]!.trim())) cut = i;
  }
  return lines.slice(0, cut).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Keeps the first five non-empty lines of a model summary. */
export function summaryLines(lines: string[]): string[] {
  return lines
    // Drop bullet or list numbering ("- ", "2. "), but not a number that starts the sentence.
    .map((l) => l.trim().replace(/^(?:[-•*]\s*|\d+[.)]\s+)/, '').trim())
    .filter(Boolean)
    .slice(0, 5);
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Numbers a new draft's sources so a marker never changes meaning within a case: a clause an earlier
 * draft called C2 is still C2, and new clauses continue the numbering. An agent who edited an
 * earlier draft can then send it after a redraft without its [C#] links pointing at other clauses.
 */
export function withStableMarkers(fresh: Source[], previous: Citation[]): { sources: Source[]; citations: Citation[] } {
  const known = new Map(previous.map((c) => [c.clauseId, c.marker]));
  let next = Math.max(0, ...previous.map((c) => Number(c.marker.slice(1)) || 0)) + 1;
  const sources = fresh.map((s) => {
    const marker = known.get(s.citation.clauseId) ?? `C${next++}`;
    return { ...s, marker, citation: { ...s.citation, marker } };
  });
  const added = sources.filter((s) => !known.has(s.citation.clauseId)).map((s) => s.citation);
  return { sources, citations: [...previous, ...added] };
}

import type { Citation } from '@hr/shared';
import { NO_ANSWER, type Excerpt } from '../../prompts/answer';
import type { RetrievedClause } from '../retrieval/hybrid-retriever';

export type Source = Excerpt & { citation: Citation };

const MAX_EXCERPT_CHARS = 1_200;

/** Retrieved clauses as numbered excerpts: C1, C2… are the markers the model cites. */
export function toSources(results: RetrievedClause[]): Source[] {
  return results.map((r, i) => {
    const marker = `C${i + 1}`;
    const heading = r.headingPath.split(' > ').at(-1) || r.policyName;
    return {
      marker,
      policyName: r.policyName,
      versionLabel: r.versionLabel,
      heading,
      text: r.text.length > MAX_EXCERPT_CHARS ? `${r.text.slice(0, MAX_EXCERPT_CHARS)}…` : r.text,
      citation: {
        marker,
        clauseId: r.clauseId,
        versionId: r.versionId,
        policyName: r.policyName,
        versionLabel: r.versionLabel,
        clauseNo: r.clauseNo,
        heading,
      },
    };
  });
}

const MARKER = /\[(C\d+)\]/g;
const NUMBER = /(?<![\w.])\d+(?:[.,]\d+)*(?![\w])/g;

function numbersIn(text: string): Set<string> {
  return new Set([...text.matchAll(NUMBER)].map((m) => normaliseNumber(m[0])));
}

/** "5,00,000" and "500000" are the same number; "1.50" and "1.5" too. */
function normaliseNumber(raw: string): string {
  const plain = raw.replace(/,/g, '');
  return plain.includes('.') ? String(Number(plain)) : plain.replace(/^0+(?=\d)/, '');
}

export type Verification = { ok: boolean; cited: Source[]; problems: string[] };

/**
 * Checks an answer before it is shown as final (PRD AI-01):
 * it cites at least one excerpt, cites only excerpts it was given, and every number it states
 * appears in a cited excerpt, so a figure the model made up or calculated is caught.
 */
export function verifyAnswer(answer: string, sources: Source[]): Verification {
  const problems: string[] = [];
  const markers = [...new Set([...answer.matchAll(MARKER)].map((m) => m[1]!))];
  if (markers.length === 0) problems.push('The answer cites no policy excerpt.');

  const unknown = markers.filter((m) => !sources.some((s) => s.marker === m));
  if (unknown.length) problems.push(`The answer cites excerpts it was not given: ${unknown.join(', ')}.`);

  const cited = sources.filter((s) => markers.includes(s.marker));
  const allowed = numbersIn(cited.map((s) => `${s.heading}\n${s.text}`).join('\n'));
  const stated = numbersIn(answer.replace(MARKER, ''));
  const ungrounded = [...stated].filter((n) => !allowed.has(n));
  if (ungrounded.length) problems.push(`Numbers not found in the cited excerpts: ${ungrounded.join(', ')}.`);

  return { ok: problems.length === 0, cited, problems };
}

/**
 * Holds back the start of a streamed answer until it is clear whether the model said NO_ANSWER,
 * so that sentinel never reaches the employee.
 */
export class NoAnswerGate {
  private buffer = '';
  private decided = false;
  noAnswer = false;

  push(chunk: string): string {
    if (this.decided) return this.noAnswer ? '' : chunk;
    this.buffer += chunk;
    const head = this.buffer.trimStart().toUpperCase();
    if (head.length < NO_ANSWER.length && NO_ANSWER.startsWith(head)) return '';
    return this.decide(head);
  }

  flush(): string {
    if (this.decided) return '';
    const head = this.buffer.trim().toUpperCase();
    if (head === '') {
      this.decided = true;
      this.noAnswer = true;
      return '';
    }
    return this.decide(head);
  }

  private decide(head: string): string {
    this.decided = true;
    this.noAnswer = head.startsWith(NO_ANSWER);
    return this.noAnswer ? '' : this.buffer.trimStart();
  }
}

export function wordCount(text: string): number {
  return text.replace(MARKER, '').split(/\s+/).filter((token) => /\w/.test(token)).length;
}

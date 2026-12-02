/**
 * Recognises a numbered clause at the start of a line ("4.2 Earned leave", "5. Casual leave",
 * "Clause 7: ..."), without mistaking quantities ("18 days", "1.5 days per month") for clauses.
 */
const KEYWORD = /^(?:clause|section|article|rule)\s+(\d{1,3}(?:\.\d{1,3}){0,4})\s*[.:)\-–]?\s*(.*)$/i;
const NUMBERED = /^(\d{1,3}(?:\.\d{1,3}){0,4})(\.|\))?\s+(\S.*)$/;
const STARTS_LIKE_TEXT = /^[A-Z(“"']/;

export type ClauseMatch = { number: string; rest: string };

export function matchClauseNumber(line: string): ClauseMatch | null {
  const keyword = KEYWORD.exec(line);
  if (keyword) return { number: keyword[1]!, rest: keyword[2]!.trim() };

  const m = NUMBERED.exec(line);
  if (!m) return null;
  const [, number, delimiter, rest] = m as unknown as [string, string, string | undefined, string];
  const dotted = number.includes('.');
  // "18 days" has no delimiter and no dots; "1.5 days" continues in lower case.
  if (!dotted && !delimiter) return null;
  if (!STARTS_LIKE_TEXT.test(rest)) return null;
  return { number, rest: rest.trim() };
}

export function clauseDepth(number: string): number {
  return number.split('.').length;
}

/**
 * True when `line` is a clause title on its own ("4.3 Carry forward") and `next` starts the
 * clause's text. A wrapped sentence continues in lower case, so it doesn't count.
 */
export function endsAtClauseTitle(line: string, next: string): boolean {
  const match = matchClauseNumber(line);
  return match !== null && match.rest.length > 0 && looksLikeTitle(match.rest) && STARTS_LIKE_TEXT.test(next);
}

/** A clause line that is really a title ("4.3 Carry forward"), not a sentence with content. */
export function looksLikeTitle(rest: string): boolean {
  if (rest.length === 0) return true;
  return rest.length <= 80 && !/[.:;,]$/.test(rest) && rest.split(/\s+/).length <= 10;
}

/**
 * Reciprocal rank fusion: merges ranked lists without needing comparable scores.
 * score(id) = Σ 1 / (k + rank), rank starting at 1. k = 60 is the usual default.
 */
export function reciprocalRankFusion(lists: string[][], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1)));
  }
  return scores;
}

import type { RetrievedClause } from '../retrieval/hybrid-retriever';

/**
 * Retrieval confidence in [0, 1] for the "answer or hand off" decision (PRD AI-04).
 *
 * Reranker scores alone are badly calibrated (bge-reranker-base gave a correct clause 0.014), so this
 * takes the strongest of three signals:
 * - the top rerank score;
 * - the best vector similarity among the top results, mapped from [VECTOR_FLOOR, VECTOR_CEIL] to [0, 1];
 * - a fixed, modest credit when the top clause also matched on keywords.
 * The threshold it is compared with lives in admin settings and is tuned on the eval set (milestone 5).
 * Answers still pass two later gates: the model can reply NO_ANSWER, and the answer is verified.
 */
export const VECTOR_FLOOR = 0.4;
export const VECTOR_CEIL = 0.7;
export const KEYWORD_CREDIT = 0.5;

export function retrievalConfidence(results: RetrievedClause[]): number {
  const top = results[0];
  if (!top) return 0;
  const bestSimilarity = Math.max(0, ...results.slice(0, 3).map((r) => r.vectorSimilarity ?? 0));
  const vector = clamp((bestSimilarity - VECTOR_FLOOR) / (VECTOR_CEIL - VECTOR_FLOOR));
  const rerank = top.rerankScore ?? 0;
  const keyword = top.keywordRank !== null ? KEYWORD_CREDIT : 0;
  return Math.round(Math.max(vector, rerank, keyword) * 1000) / 1000;
}

function clamp(x: number): number {
  return Math.min(1, Math.max(0, x));
}

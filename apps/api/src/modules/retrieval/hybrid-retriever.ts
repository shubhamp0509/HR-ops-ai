import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import { clauses, policies, policyVersions, type Db } from '@hr/db';
import type { EmployeeProfile } from '@hr/shared';
import { DB } from '../../db/db.module';
import { embeddingText } from '../knowledge/domain';
import { EMBEDDING_PROVIDER, RERANKER, type EmbeddingProvider, type Reranker } from '../llm/llm.types';
import { reciprocalRankFusion } from './rrf';
import { keepMostSpecific, specificity } from './specificity';

/**
 * Which clauses a search may return.
 * - version: one version, any status (the owner's test step).
 * - employee: live versions in force on `asOf` whose scope matches the employee (PRD AI-02),
 *   filtered in SQL before ranking. Within a policy, the most specific matching version wins.
 */
export type RetrievalScope =
  | { kind: 'version'; versionId: string }
  | { kind: 'employee'; profile: EmployeeProfile; asOf: string };

export type RetrievedClause = {
  clauseId: string;
  versionId: string;
  policyId: string;
  policyName: string;
  versionLabel: string;
  specificity: number;
  clauseNo: string | null;
  headingPath: string;
  text: string;
  page: number | null;
  /** Rerank score in [0, 1] when the reranker ran, otherwise the fused score scaled to [0, 1]. */
  score: number;
  rerankScore: number | null;
  /** Cosine similarity to the question, when the clause was found by vector search. */
  vectorSimilarity: number | null;
  fusedScore: number;
  keywordRank: number | null;
  vectorRank: number | null;
};

export type RetrievalResult = {
  results: RetrievedClause[];
  /** Plain-language notes when part of the pipeline was unavailable. */
  warnings: string[];
  timingsMs: Record<string, number>;
};

export type SearchOptions = { topK?: number; perList?: number; rerankCandidates?: number };

/** Keyword + vector search, fused with RRF, then reranked by a cross-encoder (PRD AI-03). */
@Injectable()
export class HybridRetriever {
  private readonly logger = new Logger(HybridRetriever.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    @Inject(RERANKER) private readonly reranker: Reranker,
  ) {}

  async search(query: string, scope: RetrievalScope, options: SearchOptions = {}): Promise<RetrievalResult> {
    const topK = options.topK ?? 5;
    const perList = options.perList ?? 20;
    const warnings: string[] = [];
    const timingsMs: Record<string, number> = {};
    const where = scopeFilter(scope);

    const [keywordIds, vectorHits] = await Promise.all([
      timed(timingsMs, 'keyword', () => this.keywordSearch(query, where, perList)),
      timed(timingsMs, 'vector', () => this.vectorSearch(query, where, perList, warnings)),
    ]);
    const vectorIds = vectorHits.map((h) => h.id);
    const similarity = new Map(vectorHits.map((h) => [h.id, h.similarity]));

    const fused = reciprocalRankFusion([keywordIds, vectorIds]);
    const candidateIds = [...fused.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, options.rerankCandidates ?? 30)
      .map(([id]) => id);
    if (candidateIds.length === 0) return { results: [], warnings, timingsMs };

    const rows = await this.db
      .select({
        id: clauses.id,
        versionId: clauses.versionId,
        clauseNo: clauses.clauseNo,
        headingPath: clauses.headingPath,
        text: clauses.text,
        page: clauses.page,
        policyId: policyVersions.policyId,
        policyName: policies.name,
        versionLabel: policyVersions.versionLabel,
        appliesTo: policyVersions.appliesTo,
      })
      .from(clauses)
      .innerJoin(policyVersions, eq(policyVersions.id, clauses.versionId))
      .innerJoin(policies, eq(policies.id, policyVersions.policyId))
      .where(inArray(clauses.id, candidateIds));
    const byId = new Map(rows.map((r) => [r.id, { ...r, specificity: specificity(r.appliesTo) }]));
    let candidates = candidateIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
    if (scope.kind === 'employee') candidates = keepMostSpecific(candidates);

    let rerankScores: number[] | null = null;
    try {
      rerankScores = await timed(timingsMs, 'rerank', () => this.reranker.rerank(query, candidates.map(embeddingText)));
    } catch (err) {
      this.logger.warn(`Reranker failed: ${(err as Error).message}`);
      warnings.push('The reranker was unavailable, so results are in search order.');
    }

    const maxFused = Math.max(...candidates.map((c) => fused.get(c.id) ?? 0));
    const results = candidates
      .map((c, i): RetrievedClause => {
        const fusedScore = fused.get(c.id) ?? 0;
        const rerankScore = rerankScores?.[i] ?? null;
        const keywordIndex = keywordIds.indexOf(c.id);
        const vectorIndex = vectorIds.indexOf(c.id);
        return {
          clauseId: c.id,
          versionId: c.versionId,
          policyId: c.policyId,
          policyName: c.policyName,
          versionLabel: c.versionLabel,
          specificity: c.specificity,
          clauseNo: c.clauseNo,
          headingPath: c.headingPath,
          text: c.text,
          page: c.page,
          score: rerankScore ?? (maxFused > 0 ? fusedScore / maxFused : 0),
          rerankScore,
          vectorSimilarity: similarity.get(c.id) ?? null,
          fusedScore,
          keywordRank: keywordIndex >= 0 ? keywordIndex + 1 : null,
          vectorRank: vectorIndex >= 0 ? vectorIndex + 1 : null,
        };
      })
      .sort((a, b) => b.score - a.score || b.specificity - a.specificity || b.fusedScore - a.fusedScore)
      .slice(0, topK);

    return { results, warnings, timingsMs };
  }

  /** Any-term match (OR), ranked by cover density, so a question doesn't need every word to match. */
  private async keywordSearch(query: string, where: SQL, limit: number): Promise<string[]> {
    const result = await this.db.execute<{ id: string }>(sql`
      SELECT c.id
      FROM clauses c,
           LATERAL (SELECT replace(plainto_tsquery('english', ${query})::text, ' & ', ' | ')::tsquery AS q) tq
      WHERE ${where} AND c.tsv @@ tq.q
      ORDER BY ts_rank_cd(c.tsv, tq.q) DESC, c.ordinal
      LIMIT ${limit}`);
    return result.rows.map((r) => r.id);
  }

  private async vectorSearch(
    query: string,
    where: SQL,
    limit: number,
    warnings: string[],
  ): Promise<{ id: string; similarity: number }[]> {
    let vector: number[];
    try {
      [vector] = (await this.embeddings.embed([query])) as [number[]];
    } catch (err) {
      this.logger.warn(`Embedding failed: ${(err as Error).message}`);
      warnings.push('Semantic search was unavailable, so only keyword matches were used.');
      return [];
    }
    const literal = `[${vector.join(',')}]`;
    // Iterative scans keep HNSW from returning too few rows when the WHERE filter is selective.
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
      const result = await tx.execute<{ id: string; distance: number }>(sql`
        SELECT c.id, c.embedding <=> ${literal}::vector AS distance
        FROM clauses c
        WHERE ${where} AND c.embedding IS NOT NULL
        ORDER BY distance
        LIMIT ${limit}`);
      return result.rows.map((r) => ({ id: r.id, similarity: 1 - Number(r.distance) }));
    });
  }
}

function scopeFilter(scope: RetrievalScope): SQL {
  switch (scope.kind) {
    case 'version':
      return sql`c.version_id = ${scope.versionId}`;
    case 'employee': {
      const { state, grade, employmentType, tenureMonths } = scope.profile;
      // An empty list on a clause means "everyone" for that dimension.
      return sql`c.version_id IN (
          SELECT v.id FROM policy_versions v
          WHERE v.status = 'live'
            AND v.effective_from <= ${scope.asOf}
            AND (v.effective_to IS NULL OR v.effective_to >= ${scope.asOf}))
        AND (cardinality(c.states) = 0 OR ${state} = ANY(c.states))
        AND (cardinality(c.grades) = 0 OR ${grade} = ANY(c.grades))
        AND (cardinality(c.employment_types) = 0 OR ${employmentType} = ANY(c.employment_types))
        AND (c.min_tenure_months IS NULL OR c.min_tenure_months <= ${tenureMonths})`;
    }
  }
}

async function timed<T>(timings: Record<string, number>, key: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    timings[key] = Math.round(performance.now() - start);
  }
}

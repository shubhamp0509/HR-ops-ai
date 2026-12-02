import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { clauses, policies, policyVersions, type Db } from '@hr/db';
import { CreateFaqVersionRequestSchema, type ParseStats } from '@hr/shared';
import { DB } from '../../db/db.module';
import { FILE_STORAGE, type FileStorage } from '../../storage/file-storage';
import { AuditService } from '../audit/audit.service';
import { EMBEDDING_PROVIDER, type EmbeddingProvider } from '../llm/llm.types';
import { embeddingText, todayInIndia } from './domain';
import { FAQ_MIME } from './knowledge.common';
import { blocksToText, DocumentParseError } from './parsing/blocks';
import { chunkBlocks, faqToChunks, type Chunk } from './parsing/chunker';
import { DocumentParser } from './parsing/document-parser';
import { detectSourceType } from './parsing/file-type';
import { TagSuggester } from './tagging/tag-suggester';

export const KEYWORD_ONLY_WARNING = 'Indexed for keyword search only: the embedding server was unavailable.';

export class IngestionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IngestionError';
  }
}

/**
 * The background half of ingestion: parse → chunk → suggest tags, and index (copy scope tags
 * onto clauses, embed). Every step is idempotent and checks the version's status first, so a
 * retried or duplicated job is harmless.
 */
@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    private readonly parser: DocumentParser,
    private readonly tagger: TagSuggester,
    private readonly audit: AuditService,
  ) {}

  async parseVersion(versionId: string): Promise<{ clauseCount: number } | null> {
    const [row] = await this.db
      .select({
        status: policyVersions.status,
        storageKey: policyVersions.sourceStorageKey,
        fileName: policyVersions.sourceFileName,
        mimeType: policyVersions.sourceMimeType,
        policyName: policies.name,
      })
      .from(policyVersions)
      .innerJoin(policies, eq(policies.id, policyVersions.policyId))
      .where(eq(policyVersions.id, versionId));
    if (!row || row.status !== 'draft' || !row.storageKey) return null;

    const buffer = await this.storage.get(row.storageKey);
    const isFaq = row.mimeType === FAQ_MIME;
    const { chunks, rawText, stats } = isFaq
      ? this.parseFaq(buffer, row.policyName)
      : await this.parseDocument(buffer, row.fileName ?? 'upload');
    if (chunks.length === 0) {
      throw new DocumentParseError('No text could be found in this document. If it is a scan, check that OCR is turned on.');
    }

    const tagSuggestion = await this.tagger.suggest({ policyName: row.policyName, text: rawText });

    const written = await this.db.transaction(async (tx) => {
      // The owner may have discarded the draft while we were parsing.
      const locked = await tx.execute<{ status: string }>(
        sql`SELECT status FROM policy_versions WHERE id = ${versionId} FOR UPDATE`,
      );
      if (locked.rows[0]?.status !== 'draft') return false;

      await tx.delete(clauses).where(eq(clauses.versionId, versionId));
      for (let i = 0; i < chunks.length; i += 200) {
        await tx.insert(clauses).values(
          chunks.slice(i, i + 200).map((c) => ({
            versionId,
            kind: isFaq ? ('faq' as const) : ('policy' as const),
            clauseNo: c.clauseNo,
            headingPath: c.headingPath,
            text: c.text,
            ordinal: c.ordinal,
            page: c.page,
            tokenCount: c.tokenCount,
          })),
        );
      }
      await tx
        .update(policyVersions)
        .set({ status: 'parsed', rawText, parseStats: stats, tagSuggestion, ingestionError: null, updatedAt: new Date() })
        .where(eq(policyVersions.id, versionId));
      await this.audit.record(
        {
          actorUserId: null,
          action: 'version.parsed',
          entityType: 'policy_version',
          entityId: versionId,
          payload: { clauseCount: chunks.length, sourceType: stats.sourceType, ocrPages: stats.ocrPages, tagSource: tagSuggestion.source },
        },
        tx,
      );
      return true;
    });
    return written ? { clauseCount: chunks.length } : null;
  }

  /**
   * Copies the confirmed scope onto every clause (so retrieval can filter before ranking, PRD AI-02)
   * and embeds clauses that don't have a vector yet. Re-tagging only re-copies tags.
   */
  async indexVersion(versionId: string, options: { requireEmbeddings?: boolean } = {}): Promise<{ embedded: number } | null> {
    const [version] = await this.db
      .select({ status: policyVersions.status, appliesTo: policyVersions.appliesTo, parseStats: policyVersions.parseStats })
      .from(policyVersions)
      .where(eq(policyVersions.id, versionId));
    if (!version || version.status !== 'tagged') return null;

    const scope = version.appliesTo;
    await this.db
      .update(clauses)
      .set({
        states: scope.states,
        grades: scope.grades,
        employmentTypes: scope.employmentTypes,
        minTenureMonths: scope.minTenureMonths,
      })
      .where(eq(clauses.versionId, versionId));

    const missing = await this.db
      .select({ id: clauses.id, headingPath: clauses.headingPath, text: clauses.text })
      .from(clauses)
      .where(and(eq(clauses.versionId, versionId), isNull(clauses.embedding)))
      .orderBy(clauses.ordinal);

    let embedded = 0;
    let warning: string | null = null;
    if (missing.length) {
      try {
        const vectors = await this.embeddings.embed(missing.map(embeddingText));
        await this.db.transaction(async (tx) => {
          for (const [i, clause] of missing.entries()) {
            await tx.update(clauses).set({ embedding: vectors[i] }).where(eq(clauses.id, clause.id));
          }
        });
        embedded = missing.length;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        if (options.requireEmbeddings !== false) {
          throw new IngestionError(`Embeddings could not be created (${reason}). Check that the embedding server is running, then retry.`);
        }
        warning = KEYWORD_ONLY_WARNING;
        this.logger.warn(`${versionId}: ${warning} (${reason})`);
      }
    }

    const stats: ParseStats | null = version.parseStats && warning
      ? { ...version.parseStats, warnings: [...version.parseStats.warnings, warning] }
      : version.parseStats;
    await this.db
      .update(policyVersions)
      .set({ status: 'testing', parseStats: stats, ingestionError: null, updatedAt: new Date() })
      .where(and(eq(policyVersions.id, versionId), eq(policyVersions.status, 'tagged')));
    await this.audit.record({
      actorUserId: null,
      action: 'version.indexed',
      entityType: 'policy_version',
      entityId: versionId,
      payload: { embedded, keywordOnly: warning !== null },
    });
    return { embedded };
  }

  /**
   * Embeds every clause that has no vector yet, in any version (for example versions indexed
   * keyword-only while the embedding server was down), and clears their keyword-only warning.
   * Status is untouched, so live versions stay live.
   */
  async embedMissingClauses(onlyVersionIds?: string[]): Promise<{ clauses: number; versions: number }> {
    const missing = await this.db
      .select({ id: clauses.id, versionId: clauses.versionId, headingPath: clauses.headingPath, text: clauses.text })
      .from(clauses)
      .where(and(isNull(clauses.embedding), onlyVersionIds ? inArray(clauses.versionId, onlyVersionIds) : undefined))
      .orderBy(clauses.versionId, clauses.ordinal);
    if (missing.length === 0) return { clauses: 0, versions: 0 };

    const vectors = await this.embeddings.embed(missing.map(embeddingText));
    const versionIds = [...new Set(missing.map((c) => c.versionId))];
    await this.db.transaction(async (tx) => {
      for (const [i, clause] of missing.entries()) {
        await tx.update(clauses).set({ embedding: vectors[i] }).where(eq(clauses.id, clause.id));
      }
      await tx.execute(sql`
        UPDATE policy_versions
        SET parse_stats = jsonb_set(
          parse_stats, '{warnings}',
          COALESCE((SELECT jsonb_agg(w) FROM jsonb_array_elements(parse_stats->'warnings') w WHERE w #>> '{}' <> ${KEYWORD_ONLY_WARNING}), '[]'::jsonb))
        WHERE id IN (${sql.join(versionIds.map((id) => sql`${id}`), sql`, `)}) AND parse_stats IS NOT NULL`);
      for (const versionId of versionIds) {
        await this.audit.record(
          { actorUserId: null, action: 'version.embeddings_backfilled', entityType: 'policy_version', entityId: versionId, payload: {} },
          tx,
        );
      }
    });
    return { clauses: missing.length, versions: versionIds.length };
  }

  /** Called when a job has failed for the last time. The status stays put so the owner can retry. */
  async recordFailure(versionId: string, err: unknown): Promise<void> {
    const message =
      err instanceof DocumentParseError || err instanceof IngestionError
        ? err.message
        : `Processing failed: ${err instanceof Error ? err.message : String(err)}`;
    await this.db
      .update(policyVersions)
      .set({ ingestionError: message.slice(0, 1000), updatedAt: new Date() })
      .where(eq(policyVersions.id, versionId));
  }

  /** Daily: live versions whose effective_to has passed become retired. */
  async retireExpired(now: Date = new Date()): Promise<number> {
    const today = todayInIndia(now);
    const result = await this.db.execute<{ id: string }>(sql`
      UPDATE policy_versions
      SET status = 'retired', retired_at = now(), updated_at = now()
      WHERE status = 'live' AND effective_to IS NOT NULL AND effective_to < ${today}
      RETURNING id`);
    for (const { id } of result.rows) {
      await this.audit.record({ actorUserId: null, action: 'version.retired', entityType: 'policy_version', entityId: id, payload: { reason: 'effective_to passed' } });
    }
    return result.rows.length;
  }

  private parseFaq(buffer: Buffer, policyName: string) {
    const pairs = CreateFaqVersionRequestSchema.shape.pairs.parse(JSON.parse(buffer.toString('utf8')));
    const chunks = faqToChunks(pairs, policyName).map(sanitizeChunk);
    const rawText = chunks.map((c) => c.text).join('\n\n');
    const stats: ParseStats = { sourceType: 'faq', pageCount: null, clauseCount: chunks.length, characters: rawText.length, ocrPages: [], warnings: [] };
    return { chunks, rawText, stats };
  }

  private async parseDocument(buffer: Buffer, fileName: string) {
    const type = detectSourceType(buffer, fileName);
    const parsed = await this.parser.parse(buffer, type);
    const chunks = chunkBlocks(parsed.blocks).map(sanitizeChunk);
    const rawText = stripNul(blocksToText(parsed.blocks));
    const stats: ParseStats = {
      sourceType: type,
      pageCount: parsed.pageCount,
      clauseCount: chunks.length,
      characters: rawText.length,
      ocrPages: parsed.ocrPages,
      warnings: parsed.warnings,
    };
    return { chunks, rawText, stats };
  }
}

/** Postgres text columns reject NUL characters, which some PDFs contain. */
function stripNul(text: string): string {
  return text.replace(/\u0000/g, '');
}

function sanitizeChunk(chunk: Chunk): Chunk {
  return { ...chunk, text: stripNul(chunk.text), headingPath: stripNul(chunk.headingPath) };
}

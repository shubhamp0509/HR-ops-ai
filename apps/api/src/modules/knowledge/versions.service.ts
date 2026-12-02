import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { clauses, policies, policyVersions, policyVersionTests, users, type Db } from '@hr/db';
import {
  canAccess,
  type AuthUser,
  type ClauseView,
  type ConfirmTagsRequest,
  type FaqPair,
  type PolicyDocument,
  type TestResultItem,
  type VersionDetail,
  type VersionTest,
} from '@hr/shared';
import { DB } from '../../db/db.module';
import { FILE_STORAGE, type FileStorage } from '../../storage/file-storage';
import { AuditService } from '../audit/audit.service';
import { HybridRetriever } from '../retrieval/hybrid-retriever';
import { addDays, addMonths, cleanUploadName, nextVersionLabel, normalizeScope, sameScope, todayInIndia } from './domain';
import { IngestionQueue } from './ingestion.queue';
import {
  assertCanManage,
  assertStatus,
  canManage,
  FAQ_MIME,
  isUniqueViolation,
  loadVersionSummaries,
} from './knowledge.common';
import { DocumentParseError } from './parsing/blocks';
import { detectSourceType, SOURCE_EXTENSION, SOURCE_MIME } from './parsing/file-type';

/** enqueue: false lets scripts run the ingestion steps inline instead of through the worker. */
export type JobOptions = { enqueue?: boolean };

type Source = { buffer: Buffer; fileName: string; mimeType: string; ext: string };

/** The owner-facing ingestion workflow (PRD §Ingestion steps). Background parts run in IngestionService. */
@Injectable()
export class VersionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly queue: IngestionQueue,
    private readonly retriever: HybridRetriever,
    private readonly audit: AuditService,
  ) {}

  // ---------- Step 1: add ----------

  async uploadDocument(
    user: AuthUser,
    policyId: string,
    file: { buffer: Buffer; originalname: string },
    options: JobOptions = {},
  ): Promise<VersionDetail> {
    const policy = await this.loadPolicyForManage(user, policyId);
    if (policy.kind !== 'document') throw new BadRequestException('This is an FAQ set. Edit its questions instead of uploading a file.');
    const fileName = cleanUploadName(file.originalname);
    let type;
    try {
      type = detectSourceType(file.buffer, fileName);
    } catch (err) {
      if (err instanceof DocumentParseError) throw new BadRequestException(err.message);
      throw err;
    }
    return this.createVersion(user, policy.id, { buffer: file.buffer, fileName, mimeType: SOURCE_MIME[type], ext: SOURCE_EXTENSION[type] }, options);
  }

  async createFaqVersion(user: AuthUser, policyId: string, pairs: FaqPair[], options: JobOptions = {}): Promise<VersionDetail> {
    const policy = await this.loadPolicyForManage(user, policyId);
    if (policy.kind !== 'faq') throw new BadRequestException('This policy takes an uploaded document, not FAQ pairs.');
    const buffer = Buffer.from(JSON.stringify(pairs, null, 2), 'utf8');
    return this.createVersion(user, policy.id, { buffer, fileName: 'faqs.json', mimeType: FAQ_MIME, ext: 'json' }, options);
  }

  private async createVersion(user: AuthUser, policyId: string, source: Source, options: JobOptions): Promise<VersionDetail> {
    const id = randomUUID();
    const key = `policies/${policyId}/${id}/source.${source.ext}`;
    await this.storage.put(key, source.buffer);
    try {
      // Two uploads at once can pick the same next label; the unique index catches it, so retry.
      for (let attempt = 0; ; attempt++) {
        try {
          await this.db.transaction(async (tx) => {
            const labels = await tx
              .select({ label: policyVersions.versionLabel })
              .from(policyVersions)
              .where(eq(policyVersions.policyId, policyId));
            await tx.insert(policyVersions).values({
              id,
              policyId,
              versionLabel: nextVersionLabel(labels.map((l) => l.label)),
              status: 'draft',
              sourceFileName: source.fileName,
              sourceMimeType: source.mimeType,
              sourceStorageKey: key,
              createdByUserId: user.id,
            });
            await this.audit.record(
              { actorUserId: user.id, action: 'version.uploaded', entityType: 'policy_version', entityId: id, payload: { policyId, fileName: source.fileName, bytes: source.buffer.length } },
              tx,
            );
          });
          break;
        } catch (err) {
          if (!isUniqueViolation(err) || attempt >= 2) throw err;
        }
      }
    } catch (err) {
      await this.storage.delete(key).catch(() => undefined);
      throw err;
    }
    if (options.enqueue !== false) await this.queue.parse(id);
    return this.get(user, id);
  }

  // ---------- Read ----------

  async get(user: AuthUser, versionId: string): Promise<VersionDetail> {
    const [summary] = await loadVersionSummaries(this.db, eq(policyVersions.id, versionId));
    if (!summary) throw new NotFoundException('Version not found');

    const [extra] = await this.db
      .select({
        tagSuggestion: policyVersions.tagSuggestion,
        parseStats: policyVersions.parseStats,
        policyName: policies.name,
        policyTopic: policies.topic,
        policyKind: policies.kind,
        ownerUserId: policies.ownerUserId,
        clauseCount: sql<number>`(SELECT count(*)::int FROM clauses WHERE version_id = ${versionId})`,
      })
      .from(policyVersions)
      .innerJoin(policies, eq(policies.id, policyVersions.policyId))
      .where(eq(policyVersions.id, versionId));

    return {
      ...summary,
      policy: { id: summary.policyId, name: extra!.policyName, topic: extra!.policyTopic, kind: extra!.policyKind },
      tagSuggestion: extra!.tagSuggestion,
      parseStats: extra!.parseStats,
      clauseCount: extra!.clauseCount,
      tests: await this.loadTests(versionId),
      canManage: canManage(user, extra!.ownerUserId),
    };
  }

  async listClauses(versionId: string): Promise<ClauseView[]> {
    await this.loadVersion(versionId);
    return this.db
      .select({
        id: clauses.id,
        clauseNo: clauses.clauseNo,
        headingPath: clauses.headingPath,
        text: clauses.text,
        ordinal: clauses.ordinal,
        kind: clauses.kind,
        page: clauses.page,
      })
      .from(clauses)
      .where(eq(clauses.versionId, versionId))
      .orderBy(asc(clauses.ordinal));
  }

  /** The read-only view employees reach from a citation. Employees only see live and retired versions. */
  async getDocument(user: AuthUser, versionId: string): Promise<PolicyDocument> {
    const [row] = await this.db
      .select({
        id: policyVersions.id,
        versionLabel: policyVersions.versionLabel,
        status: policyVersions.status,
        effectiveFrom: policyVersions.effectiveFrom,
        effectiveTo: policyVersions.effectiveTo,
        appliesTo: policyVersions.appliesTo,
        policyId: policies.id,
        policyName: policies.name,
        policyTopic: policies.topic,
      })
      .from(policyVersions)
      .innerJoin(policies, eq(policies.id, policyVersions.policyId))
      .where(eq(policyVersions.id, versionId));
    const published = row && (row.status === 'live' || row.status === 'retired');
    if (!row || (!published && !canAccess(user.role, 'policies'))) throw new NotFoundException('Policy not found');

    const { policyId, policyName, policyTopic, ...version } = row;
    return {
      policy: { id: policyId, name: policyName, topic: policyTopic },
      version,
      clauses: await this.listClauses(versionId),
    };
  }

  async getSource(versionId: string): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
    const version = await this.loadVersion(versionId);
    if (!version.sourceStorageKey) throw new NotFoundException('This version has no source file');
    return {
      buffer: await this.storage.get(version.sourceStorageKey),
      fileName: version.sourceFileName ?? 'source',
      mimeType: version.sourceMimeType === FAQ_MIME ? 'application/json' : (version.sourceMimeType ?? 'application/octet-stream'),
    };
  }

  // ---------- Step 3: tag ----------

  async confirmTags(user: AuthUser, versionId: string, body: ConfirmTagsRequest, options: JobOptions = {}): Promise<VersionDetail> {
    const version = await this.loadVersionForManage(user, versionId);
    assertStatus(version.status, ['parsed', 'testing', 'approved'], 'change the tags of');
    const appliesTo = normalizeScope(body.appliesTo);
    try {
      await this.db.transaction(async (tx) => {
        await tx
          .update(policyVersions)
          .set({
            versionLabel: body.versionLabel,
            effectiveFrom: body.effectiveFrom,
            appliesTo,
            status: 'tagged',
            // Changing the tags of an approved version needs a fresh approval.
            approvedByUserId: null,
            approvedAt: null,
            ingestionError: null,
            updatedAt: new Date(),
          })
          .where(eq(policyVersions.id, versionId));
        await this.audit.record(
          {
            actorUserId: user.id,
            action: 'version.tagged',
            entityType: 'policy_version',
            entityId: versionId,
            payload: { versionLabel: body.versionLabel, effectiveFrom: body.effectiveFrom, appliesTo, previousStatus: version.status },
          },
          tx,
        );
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException(`Another version of this policy is already labelled "${body.versionLabel}".`);
      throw err;
    }
    if (options.enqueue !== false) await this.queue.index(versionId);
    return this.get(user, versionId);
  }

  // ---------- Step 4: test and approve ----------

  async runTest(user: AuthUser, versionId: string, question: string): Promise<VersionTest> {
    const version = await this.loadVersionForManage(user, versionId);
    assertStatus(version.status, ['testing', 'approved', 'live'], 'test');

    const { results, warnings } = await this.retriever.search(question, { kind: 'version', versionId }, { topK: 3 });
    const items: TestResultItem[] = results.map((r) => ({
      clauseId: r.clauseId,
      clauseNo: r.clauseNo,
      headingPath: r.headingPath,
      excerpt: r.text.length > 320 ? `${r.text.slice(0, 317)}…` : r.text,
      score: Math.round(r.score * 1000) / 1000,
      keywordRank: r.keywordRank,
      vectorRank: r.vectorRank,
    }));
    if (items.length === 0) warnings.push('No clause in this version matched the question.');

    const [row] = await this.db
      .insert(policyVersionTests)
      .values({ versionId, question, results: items, warnings, createdByUserId: user.id })
      .returning({ id: policyVersionTests.id, createdAt: policyVersionTests.createdAt });
    return { id: row!.id, question, createdAt: row!.createdAt.toISOString(), createdBy: { id: user.id, name: user.name }, results: items, warnings };
  }

  async approve(user: AuthUser, versionId: string): Promise<VersionDetail> {
    const version = await this.loadVersionForManage(user, versionId);
    assertStatus(version.status, ['testing'], 'approve');
    const [{ count } = { count: 0 }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(policyVersionTests)
      .where(eq(policyVersionTests.versionId, versionId));
    if (count === 0) throw new ConflictException('Run at least one test question before approving.');

    await this.db.transaction(async (tx) => {
      await tx
        .update(policyVersions)
        .set({ status: 'approved', approvedByUserId: user.id, approvedAt: new Date(), updatedAt: new Date() })
        .where(eq(policyVersions.id, versionId));
      await this.audit.record({ actorUserId: user.id, action: 'version.approved', entityType: 'policy_version', entityId: versionId, payload: { testsRun: count } }, tx);
    });
    return this.get(user, versionId);
  }

  // ---------- Go live, retire, discard ----------

  /**
   * Makes the version live. A live version of the same policy with the same scope is superseded:
   * it stays valid until the day before the new version takes effect, then retires.
   * Versions with a different scope (e.g. another state) are untouched.
   */
  async publish(user: AuthUser, versionId: string): Promise<VersionDetail> {
    const version = await this.loadVersionForManage(user, versionId);
    assertStatus(version.status, ['approved'], 'publish');
    if (!version.effectiveFrom) throw new ConflictException('Set an effective date before publishing.');

    const today = todayInIndia();
    const cutoff = addDays(version.effectiveFrom, -1);
    await this.db.transaction(async (tx) => {
      await tx.update(policyVersions).set({ status: 'live', updatedAt: new Date() }).where(eq(policyVersions.id, versionId));

      const others = await tx
        .select({ id: policyVersions.id, appliesTo: policyVersions.appliesTo, effectiveTo: policyVersions.effectiveTo })
        .from(policyVersions)
        .where(and(eq(policyVersions.policyId, version.policyId), eq(policyVersions.status, 'live'), ne(policyVersions.id, versionId)));

      const superseded: { id: string; effectiveTo: string; retired: boolean }[] = [];
      for (const other of others.filter((o) => sameScope(o.appliesTo, version.appliesTo))) {
        const effectiveTo = other.effectiveTo && other.effectiveTo < cutoff ? other.effectiveTo : cutoff;
        const retired = effectiveTo < today;
        await tx
          .update(policyVersions)
          .set({ effectiveTo, ...(retired ? { status: 'retired' as const, retiredAt: new Date() } : {}), updatedAt: new Date() })
          .where(eq(policyVersions.id, other.id));
        superseded.push({ id: other.id, effectiveTo, retired });
      }

      await tx.update(policies).set({ nextReviewOn: addMonths(today, 12) }).where(eq(policies.id, version.policyId));
      await this.audit.record(
        { actorUserId: user.id, action: 'version.published', entityType: 'policy_version', entityId: versionId, payload: { effectiveFrom: version.effectiveFrom, superseded } },
        tx,
      );
    });
    return this.get(user, versionId);
  }

  /** Takes a live version out of use. It is archived, never deleted, so past answers stay auditable. */
  async retire(user: AuthUser, versionId: string): Promise<VersionDetail> {
    const version = await this.loadVersionForManage(user, versionId);
    assertStatus(version.status, ['live'], 'retire');
    const today = todayInIndia();
    await this.db.transaction(async (tx) => {
      await tx
        .update(policyVersions)
        .set({
          status: 'retired',
          retiredAt: new Date(),
          effectiveTo: version.effectiveTo && version.effectiveTo < today ? version.effectiveTo : today,
          updatedAt: new Date(),
        })
        .where(eq(policyVersions.id, versionId));
      await this.audit.record({ actorUserId: user.id, action: 'version.retired', entityType: 'policy_version', entityId: versionId, payload: { reason: 'manual' } }, tx);
    });
    return this.get(user, versionId);
  }

  /** Deletes a version that never went live (e.g. a wrong upload). Live and retired versions can't be deleted. */
  async discard(user: AuthUser, versionId: string): Promise<void> {
    const version = await this.loadVersionForManage(user, versionId);
    assertStatus(version.status, ['draft', 'parsed', 'tagged', 'testing', 'approved'], 'discard');
    await this.db.transaction(async (tx) => {
      await tx.delete(policyVersionTests).where(eq(policyVersionTests.versionId, versionId));
      await tx.delete(clauses).where(eq(clauses.versionId, versionId));
      await tx.delete(policyVersions).where(eq(policyVersions.id, versionId));
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'version.discarded',
          entityType: 'policy_version',
          entityId: versionId,
          payload: { policyId: version.policyId, versionLabel: version.versionLabel, fileName: version.sourceFileName, status: version.status },
        },
        tx,
      );
    });
    if (version.sourceStorageKey) await this.storage.delete(version.sourceStorageKey).catch(() => undefined);
  }

  /** Re-runs the step that failed. */
  async retry(user: AuthUser, versionId: string): Promise<VersionDetail> {
    const version = await this.loadVersionForManage(user, versionId);
    if (!version.ingestionError || !['draft', 'tagged'].includes(version.status)) {
      throw new ConflictException('There is nothing to retry for this version.');
    }
    await this.db.update(policyVersions).set({ ingestionError: null, updatedAt: new Date() }).where(eq(policyVersions.id, versionId));
    if (version.status === 'draft') await this.queue.parse(versionId);
    else await this.queue.index(versionId);
    return this.get(user, versionId);
  }

  // ---------- Helpers ----------

  private async loadTests(versionId: string): Promise<VersionTest[]> {
    const rows = await this.db
      .select({
        id: policyVersionTests.id,
        question: policyVersionTests.question,
        results: policyVersionTests.results,
        warnings: policyVersionTests.warnings,
        createdAt: policyVersionTests.createdAt,
        userId: users.id,
        userName: users.name,
      })
      .from(policyVersionTests)
      .innerJoin(users, eq(users.id, policyVersionTests.createdByUserId))
      .where(eq(policyVersionTests.versionId, versionId))
      .orderBy(desc(policyVersionTests.createdAt));
    return rows.map((r) => ({
      id: r.id,
      question: r.question,
      results: r.results,
      warnings: r.warnings,
      createdAt: r.createdAt.toISOString(),
      createdBy: { id: r.userId, name: r.userName },
    }));
  }

  private async loadVersion(versionId: string) {
    const [row] = await this.db
      .select({
        id: policyVersions.id,
        policyId: policyVersions.policyId,
        status: policyVersions.status,
        versionLabel: policyVersions.versionLabel,
        effectiveFrom: policyVersions.effectiveFrom,
        effectiveTo: policyVersions.effectiveTo,
        appliesTo: policyVersions.appliesTo,
        ingestionError: policyVersions.ingestionError,
        sourceFileName: policyVersions.sourceFileName,
        sourceMimeType: policyVersions.sourceMimeType,
        sourceStorageKey: policyVersions.sourceStorageKey,
        ownerUserId: policies.ownerUserId,
      })
      .from(policyVersions)
      .innerJoin(policies, eq(policies.id, policyVersions.policyId))
      .where(eq(policyVersions.id, versionId));
    if (!row) throw new NotFoundException('Version not found');
    return row;
  }

  private async loadVersionForManage(user: AuthUser, versionId: string) {
    const version = await this.loadVersion(versionId);
    assertCanManage(user, version.ownerUserId);
    return version;
  }

  private async loadPolicyForManage(user: AuthUser, policyId: string) {
    const [policy] = await this.db
      .select({ id: policies.id, kind: policies.kind, ownerUserId: policies.ownerUserId })
      .from(policies)
      .where(eq(policies.id, policyId));
    if (!policy) throw new NotFoundException('Policy not found');
    assertCanManage(user, policy.ownerUserId);
    return policy;
  }
}

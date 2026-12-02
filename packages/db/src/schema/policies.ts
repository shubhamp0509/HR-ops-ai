import { sql } from 'drizzle-orm';
import {
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';
import type {
  AppliesTo,
  ClauseKind,
  EmploymentType,
  ParseStats,
  PolicyKind,
  PolicyVersionStatus,
  TagSuggestion,
  TestResultItem,
  Topic,
} from '@hr/shared';
import { users } from './people';
import { EMBEDDING_DIMENSIONS, tsvector } from './types';

export const policies = pgTable('policies', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  topic: text('topic').$type<Topic>().notNull(),
  /** "document" versions come from an uploaded file; "faq" versions from question-and-answer pairs. */
  kind: text('kind').$type<PolicyKind>().notNull().default('document'),
  /** Every policy has one named owner (PRD §Knowledge sources). */
  ownerUserId: uuid('owner_user_id')
    .notNull()
    .references(() => users.id),
  /** Reviewed at least every 12 months. */
  nextReviewOn: date('next_review_on'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const policyVersions = pgTable(
  'policy_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    policyId: uuid('policy_id')
      .notNull()
      .references(() => policies.id),
    versionLabel: text('version_label').notNull(),
    status: text('status').$type<PolicyVersionStatus>().notNull().default('draft'),
    effectiveFrom: date('effective_from'),
    /** Set when retired. Retired versions are archived, never deleted, so past answers can be audited. */
    effectiveTo: date('effective_to'),
    appliesTo: jsonb('applies_to')
      .$type<AppliesTo>()
      .notNull()
      .default({ states: [], grades: [], employmentTypes: [], minTenureMonths: null }),
    sourceFileName: text('source_file_name'),
    sourceMimeType: text('source_mime_type'),
    sourceStorageKey: text('source_storage_key'),
    rawText: text('raw_text'),
    /** AI (or heuristic) proposal for label, effective date and scope; the owner confirms it. */
    tagSuggestion: jsonb('tag_suggestion').$type<TagSuggestion>(),
    parseStats: jsonb('parse_stats').$type<ParseStats>(),
    /** Set when a parse or index job fails for good; cleared on retry. */
    ingestionError: text('ingestion_error'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('policy_versions_policy_label_uq').on(t.policyId, t.versionLabel),
    index('policy_versions_status_idx').on(t.status),
  ],
);

/**
 * One retrievable unit: a policy clause or an approved FAQ pair.
 * Filter tags are copied from the version at index time so retrieval can filter
 * by employee before ranking (PRD AI-02) without a join on the hot path.
 */
export const clauses = pgTable(
  'clauses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    versionId: uuid('version_id')
      .notNull()
      .references(() => policyVersions.id),
    kind: text('kind').$type<ClauseKind>().notNull().default('policy'),
    clauseNo: text('clause_no'),
    headingPath: text('heading_path').notNull().default(''),
    text: text('text').notNull(),
    ordinal: integer('ordinal').notNull(),
    /** Source page for PDFs, so citations can point at it. */
    page: integer('page'),
    tokenCount: integer('token_count'),
    states: text('states').array().notNull().default(sql`'{}'::text[]`),
    grades: text('grades').array().notNull().default(sql`'{}'::text[]`),
    employmentTypes: text('employment_types')
      .array()
      .$type<EmploymentType[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    minTenureMonths: integer('min_tenure_months'),
    tsv: tsvector('tsv').generatedAlwaysAs(
      sql`to_tsvector('english', coalesce(heading_path, '') || ' ' || text)`,
    ),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('clauses_version_idx').on(t.versionId),
    index('clauses_tsv_idx').using('gin', t.tsv),
    index('clauses_embedding_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
  ],
);

/**
 * Sample questions the owner ran against a version before approving it (PRD ingestion step 4).
 * Approval requires at least one, so there is a record of what was checked.
 */
export const policyVersionTests = pgTable(
  'policy_version_tests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    versionId: uuid('version_id')
      .notNull()
      .references(() => policyVersions.id),
    question: text('question').notNull(),
    results: jsonb('results').$type<TestResultItem[]>().notNull().default([]),
    warnings: text('warnings').array().notNull().default(sql`'{}'::text[]`),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('policy_version_tests_version_idx').on(t.versionId, t.createdAt)],
);

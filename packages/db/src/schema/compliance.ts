import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type {
  ComplianceLabel,
  FlagStatus,
  ObligationStatus,
  RegDocumentStatus,
  Severity,
} from '@hr/shared';
import { users } from './people';
import { clauses, policies, policyVersions } from './policies';

export const regDocuments = pgTable('reg_documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  /** e.g. "Ministry of Labour and Employment", "EPFO". */
  issuer: text('issuer').notNull(),
  sourceUrl: text('source_url'),
  publishedOn: date('published_on'),
  fileName: text('file_name').notNull(),
  storageKey: text('storage_key').notNull(),
  status: text('status').$type<RegDocumentStatus>().notNull().default('uploaded'),
  uploadedByUserId: uuid('uploaded_by_user_id')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const regParagraphs = pgTable(
  'reg_paragraphs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => regDocuments.id),
    /** Paragraph number as printed in the source, when there is one. */
    paraNo: text('para_no'),
    ordinal: integer('ordinal').notNull(),
    page: integer('page'),
    text: text('text').notNull(),
  },
  (t) => [index('reg_paragraphs_document_idx').on(t.documentId, t.ordinal)],
);

export const obligations = pgTable('obligations', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id')
    .notNull()
    .references(() => regDocuments.id),
  paragraphId: uuid('paragraph_id')
    .notNull()
    .references(() => regParagraphs.id),
  requirement: text('requirement').notNull(),
  appliesTo: text('applies_to').notNull(),
  /** Empty = all states (central rule). */
  states: text('states').array().notNull().default(sql`'{}'::text[]`),
  effectiveDate: date('effective_date'),
  /** Verbatim quote from the source paragraph; must be a substring of it (PRD AI-14). */
  quote: text('quote').notNull(),
  status: text('status').$type<ObligationStatus>().notNull().default('draft'),
  editedByUserId: uuid('edited_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const complianceFlags = pgTable(
  'compliance_flags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    obligationId: uuid('obligation_id')
      .notNull()
      .references(() => obligations.id),
    policyId: uuid('policy_id').references(() => policies.id),
    /** Null when the label is "missing" (no clause covers the obligation). */
    clauseId: uuid('clause_id').references(() => clauses.id),
    label: text('label').$type<ComplianceLabel>().notNull(),
    severity: text('severity').$type<Severity>().notNull(),
    rationale: text('rationale').notNull(),
    suggestedText: text('suggested_text'),
    status: text('status').$type<FlagStatus>().notNull().default('unassigned'),
    reviewerUserId: uuid('reviewer_user_id').references(() => users.id),
    reviewerNote: text('reviewer_note'),
    /** Draft policy version opened when a reviewer accepts the flag. The AI never edits a live policy. */
    draftVersionId: uuid('draft_version_id').references(() => policyVersions.id),
    closedByRecheck: boolean('closed_by_recheck').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('compliance_flags_status_idx').on(t.status, t.severity)],
);

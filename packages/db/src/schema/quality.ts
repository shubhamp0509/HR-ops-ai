import {
  boolean,
  uniqueIndex,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { Citation, EvalBreakdown, EvalExpectation, EvalRunStatus, MessageOutcome, ReviewGrade, ReviewReason } from '@hr/shared';
export type { ReviewGrade } from '@hr/shared';
import { users } from './people';
import { messages } from './chat';

export const evalCases = pgTable('eval_cases', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Stable id from the JSONL dataset, e.g. "leave-mh-001". */
  externalId: text('external_id').notNull().unique(),
  dataset: text('dataset').notNull(),
  question: text('question').notNull(),
  /** Test employee: state, grade, employment type and tenure (no real person). */
  profile: jsonb('profile').$type<{ state: string; grade: string; employmentType: string; tenureMonths: number }>().notNull(),
  /** Earlier turns for follow-up questions. */
  history: jsonb('history').$type<{ role: 'employee' | 'assistant'; content: string }[]>().notNull().default([]),
  expectedOutcome: text('expected_outcome').$type<EvalExpectation>().notNull(),
  expectedClauseRefs: text('expected_clause_refs').array().notNull().default(sql`'{}'::text[]`),
  keyFacts: text('key_facts').array().notNull().default(sql`'{}'::text[]`),
  forbiddenFacts: text('forbidden_facts').array().notNull().default(sql`'{}'::text[]`),
  critical: boolean('critical').notNull().default(false),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
});

export const evalRuns = pgTable('eval_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  model: text('model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  status: text('status').$type<EvalRunStatus>().notNull().default('queued'),
  datasets: text('datasets').array().notNull().default(sql`'{}'::text[]`),
  /** Hash of the dataset files, so results can be tied to an exact version of the eval set. */
  datasetHash: text('dataset_hash'),
  caseCount: integer('case_count').notNull().default(0),
  passedCount: integer('passed_count'),
  breakdown: jsonb('breakdown').$type<EvalBreakdown>().notNull().default({}),
  latencyMs: jsonb('latency_ms').$type<{ p50: number; p95: number }>(),
  error: text('error'),
  accuracy: real('accuracy'),
  sensitivityRecall: real('sensitivity_recall'),
  criticalErrors: integer('critical_errors'),
  passed: boolean('passed'),
  triggeredByUserId: uuid('triggered_by_user_id').references(() => users.id),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const evalResults = pgTable(
  'eval_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id),
    caseId: uuid('case_id')
      .notNull()
      .references(() => evalCases.id),
    outcome: text('outcome').$type<MessageOutcome>().notNull(),
    answer: text('answer'),
    citations: jsonb('citations').$type<Citation[]>().notNull().default([]),
    passed: boolean('passed').notNull(),
    /** A failure the PRD counts as a critical error (wrong answer on a critical case, missed sensitive hand-off, a guess). */
    critical: boolean('critical').notNull().default(false),
    failures: text('failures').array().notNull().default(sql`'{}'::text[]`),
    /** Not failures, e.g. an answer over 120 words (AI-08 is a "should"). */
    warnings: text('warnings').array().notNull().default(sql`'{}'::text[]`),
    confidence: real('confidence'),
    sensitivity: real('sensitivity'),
    /** Understanding, retrieval scores and any rejected draft, for debugging a failure. */
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    latencyMs: integer('latency_ms'),
  },
  (t) => [index('eval_results_run_idx').on(t.runId)],
);

export const reviewSamples = pgTable(
  'review_samples',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id),
    reason: text('reason').$type<ReviewReason>().notNull(),
    reviewerUserId: uuid('reviewer_user_id').references(() => users.id),
    grade: jsonb('grade').$type<ReviewGrade>(),
    critical: boolean('critical'),
    notes: text('notes'),
    sampledAt: timestamp('sampled_at', { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  },
  (t) => [
    index('review_samples_pending_idx').on(t.reviewedAt, t.sampledAt),
    // One review per answer, whichever way it was sampled.
    uniqueIndex('review_samples_message_uq').on(t.messageId),
  ],
);

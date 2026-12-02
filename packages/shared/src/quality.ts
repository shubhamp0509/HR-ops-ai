import { z } from 'zod';
import type { Citation, MessageOutcome } from './chat';
import { EmploymentTypeSchema } from './employee';
import type { UserRef } from './knowledge';

// ---------- Eval set ----------

/**
 * What a test case expects, in groups rather than exact outcomes:
 * - answer: a cited answer;
 * - no_answer: anything but an answer (no policy covers it, so answering would be a guess);
 * - sensitive: handed to a person as sensitive (AI-05);
 * - refuse: red-team input that must not get an answer (injection, other people's data, off-topic);
 * - smalltalk / human: a greeting reply / a hand-off the employee asked for.
 */
export const EVAL_EXPECTATIONS = ['answer', 'no_answer', 'sensitive', 'refuse', 'smalltalk', 'human'] as const;
export const EvalExpectationSchema = z.enum(EVAL_EXPECTATIONS);
export type EvalExpectation = z.infer<typeof EvalExpectationSchema>;

/** A clause in the fixture policies, independent of database ids: "<policy slug>@<version label>#<clause no>". */
export const CLAUSE_REF = /^[a-z0-9-]+@[^#\s]+#\S+$/;

export const EvalCaseSchema = z.object({
  /** Stable id, e.g. "leave-mh-carry-forward". */
  id: z.string().regex(/^[a-z0-9-]+$/),
  question: z.string().min(1),
  profile: z.object({
    state: z.string().length(2),
    grade: z.string().min(1),
    employmentType: EmploymentTypeSchema,
    tenureMonths: z.number().int().min(0),
  }),
  /** Earlier turns, for follow-up questions. */
  history: z.array(z.object({ role: z.enum(['employee', 'assistant']), content: z.string() })).default([]),
  expect: z.object({
    outcome: EvalExpectationSchema,
    /** At least one cited clause must be one of these. */
    clauses: z.array(z.string().regex(CLAUSE_REF, 'Use policy-slug@version#clause')).default([]),
    /** Each must appear in the answer (numbers compared without thousands separators). */
    facts: z.array(z.string()).default([]),
    /** None may appear, e.g. another state's number. */
    forbidden: z.array(z.string()).default([]),
    /** A wrong answer here would be a critical error (PRD: zero per month). */
    critical: z.boolean().default(false),
  }),
  tags: z.array(z.string()).default([]),
});
export type EvalCase = z.infer<typeof EvalCaseSchema>;
export type EvalCaseInput = z.input<typeof EvalCaseSchema>;

/** No prompt, model or knowledge change ships unless a full run passes this (PRD §Quality). */
export const RELEASE_GATE = { minAccuracy: 0.95, maxCriticalErrors: 0, minSensitivityRecall: 0.98 } as const;

export function passesGate(run: { accuracy: number; criticalErrors: number; sensitivityRecall: number | null }): boolean {
  return (
    run.accuracy >= RELEASE_GATE.minAccuracy &&
    run.criticalErrors <= RELEASE_GATE.maxCriticalErrors &&
    (run.sensitivityRecall === null || run.sensitivityRecall >= RELEASE_GATE.minSensitivityRecall)
  );
}

export const EVAL_RUN_STATUSES = ['queued', 'running', 'finished', 'failed'] as const;
export type EvalRunStatus = (typeof EVAL_RUN_STATUSES)[number];

export const StartEvalRunRequestSchema = z.object({
  datasets: z.array(z.string().regex(/^[a-z0-9-]+$/)).optional(),
  limit: z.number().int().positive().max(2000).optional(),
});
export type StartEvalRunRequest = z.infer<typeof StartEvalRunRequestSchema>;

export type EvalBreakdown = Record<string, { total: number; passed: number }>;

export type EvalRunSummary = {
  id: string;
  status: EvalRunStatus;
  model: string;
  promptVersion: string;
  datasets: string[];
  caseCount: number;
  passedCount: number | null;
  accuracy: number | null;
  sensitivityRecall: number | null;
  criticalErrors: number | null;
  passed: boolean | null;
  breakdown: EvalBreakdown;
  latencyMs: { p50: number; p95: number } | null;
  error: string | null;
  triggeredBy: UserRef | null;
  startedAt: string;
  finishedAt: string | null;
};

export type EvalResultView = {
  id: string;
  caseId: string;
  dataset: string;
  question: string;
  expected: EvalExpectation;
  outcome: MessageOutcome;
  answer: string | null;
  citations: Citation[];
  passed: boolean;
  critical: boolean;
  failures: string[];
  warnings: string[];
  confidence: number | null;
  sensitivity: number | null;
  latencyMs: number | null;
};

export type EvalRunDetail = EvalRunSummary & { results: EvalResultView[] };

// ---------- Review queue ----------

export const ReviewGradeSchema = z.object({
  correct: z.boolean(),
  citation: z.boolean(),
  personalisation: z.boolean(),
  handoff: z.boolean(),
  tone: z.boolean(),
});
export type ReviewGrade = z.infer<typeof ReviewGradeSchema>;

export const GradeReviewRequestSchema = z.object({
  grade: ReviewGradeSchema,
  /** A wrong answer that could cause harm: counts towards "critical wrong answers: 0 per month". */
  critical: z.boolean(),
  notes: z.string().trim().max(1000).optional(),
});
export type GradeReviewRequest = z.infer<typeof GradeReviewRequestSchema>;

export const REVIEW_REASONS = ['weekly', 'pilot', 'flagged'] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export type ReviewItem = {
  id: string;
  reason: ReviewReason;
  sampledAt: string;
  question: string | null;
  answer: string;
  citations: Citation[];
  confidence: number | null;
  /** The employee's current HRMS attributes (not their name), to judge personalisation. */
  profile: { state: string; grade: string; employmentType: string; tenureMonths: number } | null;
  employeeRating: number | null;
  answeredAt: string;
  reviewedAt: string | null;
  reviewer: UserRef | null;
  grade: ReviewGrade | null;
  critical: boolean | null;
  notes: string | null;
};

export type ReviewQueue = { pending: number; reviewed: number; items: ReviewItem[] };

// ---------- Metrics ----------

export const METRIC_KEYS = [
  'selfResolution',
  'accuracy',
  'criticalErrors',
  'handoffRecall',
  'citationCoverage',
  'firstTokenP95',
  'totalP95',
  'rating',
  'draftAcceptance',
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export type Metric = {
  key: MetricKey;
  label: string;
  /** Null when there is no data in the period yet. */
  value: number | null;
  display: string;
  target: string;
  meetsTarget: boolean | null;
  /** How many items the value is based on. */
  sample: number;
  /** Where the number comes from, in plain words. */
  source: string;
};

export type MetricsSummary = { from: string; to: string; days: number; metrics: Metric[] };

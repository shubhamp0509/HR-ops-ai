import { z } from 'zod';
import { EmploymentTypeSchema, type EmploymentType } from './employee';
import { STATE_CODES } from './geo';
import type { AppliesTo, ClauseKind, PolicyVersionStatus } from './policy';
import { TopicSchema, type Topic } from './topics';

// ---------- Requests ----------

export const POLICY_KINDS = ['document', 'faq'] as const;
export const PolicyKindSchema = z.enum(POLICY_KINDS);
export type PolicyKind = z.infer<typeof PolicyKindSchema>;

export const CreatePolicyRequestSchema = z.object({
  name: z.string().trim().min(3).max(120),
  topic: TopicSchema,
  kind: PolicyKindSchema.default('document'),
});
export type CreatePolicyRequest = z.infer<typeof CreatePolicyRequestSchema>;

export const UpdatePolicyRequestSchema = z.object({
  ownerUserId: z.string().uuid(),
});
export type UpdatePolicyRequest = z.infer<typeof UpdatePolicyRequestSchema>;

/** Stricter than AppliesToSchema: validates state codes and normalises grades. */
export const ScopeInputSchema = z.object({
  states: z
    .array(z.string().trim().toUpperCase())
    .default([])
    .refine((codes) => codes.every((c) => STATE_CODES.includes(c)), 'Unknown state code'),
  grades: z.array(z.string().trim().toUpperCase().min(1).max(10)).default([]),
  employmentTypes: z.array(EmploymentTypeSchema).default([]),
  minTenureMonths: z.number().int().min(0).max(600).nullable().default(null),
});

export const ConfirmTagsRequestSchema = z.object({
  versionLabel: z.string().trim().min(1).max(40),
  effectiveFrom: z.string().date(),
  appliesTo: ScopeInputSchema,
});
export type ConfirmTagsRequest = z.infer<typeof ConfirmTagsRequestSchema>;

export const TestQuestionRequestSchema = z.object({
  question: z.string().trim().min(3).max(500),
});
export type TestQuestionRequest = z.infer<typeof TestQuestionRequestSchema>;

export const FaqPairSchema = z.object({
  question: z.string().trim().min(5).max(300),
  answer: z.string().trim().min(2).max(2000),
});
export type FaqPair = z.infer<typeof FaqPairSchema>;

export const CreateFaqVersionRequestSchema = z.object({
  pairs: z.array(FaqPairSchema).min(1).max(500),
});
export type CreateFaqVersionRequest = z.infer<typeof CreateFaqVersionRequestSchema>;

// ---------- Stored metadata ----------

/** What the AI (or the fallback heuristics) proposed for a version's tags. The owner confirms or edits it. */
export const TagSuggestionSchema = z.object({
  source: z.enum(['ai', 'heuristic']),
  versionLabel: z.string().nullable(),
  effectiveFrom: z.string().date().nullable(),
  appliesTo: z.object({
    states: z.array(z.string()),
    grades: z.array(z.string()),
    employmentTypes: z.array(EmploymentTypeSchema),
    minTenureMonths: z.number().int().nullable(),
  }),
  notes: z.string().nullable(),
});
export type TagSuggestion = z.infer<typeof TagSuggestionSchema>;

export type ParseStats = {
  sourceType: 'pdf' | 'docx' | 'markdown' | 'text' | 'faq';
  pageCount: number | null;
  clauseCount: number;
  characters: number;
  /** Pages read with OCR because they had no text layer. */
  ocrPages: number[];
  warnings: string[];
};

// ---------- Responses ----------

export type UserRef = { id: string; name: string };

export type VersionSummary = {
  id: string;
  policyId: string;
  versionLabel: string;
  status: PolicyVersionStatus;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  appliesTo: AppliesTo;
  sourceFileName: string | null;
  createdAt: string;
  createdBy: UserRef;
  approvedBy: UserRef | null;
  approvedAt: string | null;
  ingestionError: string | null;
  /** A background job (parse or index) is still running for this version. */
  processing: boolean;
};

export type PolicySummary = {
  id: string;
  name: string;
  slug: string;
  topic: Topic;
  kind: PolicyKind;
  owner: UserRef;
  nextReviewOn: string | null;
  liveVersionCount: number;
  latestVersion: Pick<VersionSummary, 'id' | 'versionLabel' | 'status' | 'processing' | 'ingestionError'> | null;
  createdAt: string;
};

export type PolicyDetail = PolicySummary & {
  versions: VersionSummary[];
  canManage: boolean;
};

export type TestResultItem = {
  clauseId: string;
  clauseNo: string | null;
  headingPath: string;
  excerpt: string;
  score: number;
  keywordRank: number | null;
  vectorRank: number | null;
};

export type VersionTest = {
  id: string;
  question: string;
  createdAt: string;
  createdBy: UserRef;
  results: TestResultItem[];
  warnings: string[];
};

export type VersionDetail = VersionSummary & {
  policy: { id: string; name: string; topic: Topic; kind: PolicyKind };
  tagSuggestion: TagSuggestion | null;
  parseStats: ParseStats | null;
  clauseCount: number;
  tests: VersionTest[];
  canManage: boolean;
};

export type ClauseView = {
  id: string;
  clauseNo: string | null;
  headingPath: string;
  text: string;
  ordinal: number;
  kind: ClauseKind;
  page: number | null;
};

export type PolicyDocument = {
  policy: { id: string; name: string; topic: Topic };
  version: Pick<VersionSummary, 'id' | 'versionLabel' | 'status' | 'effectiveFrom' | 'effectiveTo' | 'appliesTo'>;
  clauses: ClauseView[];
};

export type OwnerCandidate = UserRef & { role: 'policy_owner' | 'hr_admin' };

// ---------- Helpers shared by API and web ----------

/** Readable summary of who a version applies to, e.g. "Maharashtra · G3–G5 · permanent". */
export function describeScope(scope: AppliesTo, stateLabel: (code: string) => string = (c) => c): string {
  const parts: string[] = [];
  parts.push(scope.states.length ? scope.states.map(stateLabel).join(', ') : 'All states');
  parts.push(scope.grades.length ? scope.grades.join(', ') : 'All grades');
  parts.push(
    scope.employmentTypes.length
      ? scope.employmentTypes.map((t: EmploymentType) => t.replace('_', '-')).join(', ')
      : 'All employee types',
  );
  if (scope.minTenureMonths) parts.push(`${scope.minTenureMonths}+ months' tenure`);
  return parts.join(' · ');
}

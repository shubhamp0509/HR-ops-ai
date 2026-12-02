import { z } from 'zod';
import { EmploymentTypeSchema } from './employee';

/** Ingestion state machine (PRD §Ingestion steps). */
export const POLICY_VERSION_STATUSES = [
  'draft',
  'parsed',
  'tagged',
  'testing',
  'approved',
  'live',
  'retired',
] as const;
export const PolicyVersionStatusSchema = z.enum(POLICY_VERSION_STATUSES);
export type PolicyVersionStatus = z.infer<typeof PolicyVersionStatusSchema>;

/** Who a policy version applies to. An empty list means "all". */
export const AppliesToSchema = z.object({
  states: z.array(z.string().length(2)).default([]),
  grades: z.array(z.string()).default([]),
  employmentTypes: z.array(EmploymentTypeSchema).default([]),
  minTenureMonths: z.number().int().nonnegative().nullable().default(null),
});
export type AppliesTo = z.infer<typeof AppliesToSchema>;

export const CLAUSE_KINDS = ['policy', 'faq'] as const;
export type ClauseKind = (typeof CLAUSE_KINDS)[number];

/** Statuses in which a background job is still working on the version (unless it recorded an error). */
export const PROCESSING_STATUSES: readonly PolicyVersionStatus[] = ['draft', 'tagged'];

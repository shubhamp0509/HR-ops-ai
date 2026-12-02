import { z } from 'zod';

export const EMPLOYMENT_TYPES = ['permanent', 'contract', 'fixed_term', 'intern'] as const;
export const EmploymentTypeSchema = z.enum(EMPLOYMENT_TYPES);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

/**
 * The attributes personalisation needs (PRD AI-02). Read live from the HRMS on each request,
 * never indexed or cached alongside policy content.
 */
export const EmployeeProfileSchema = z.object({
  employeeId: z.string(),
  /** Indian state/UT code, e.g. "MH", "KA". */
  state: z.string().length(2),
  city: z.string(),
  grade: z.string(),
  employmentType: EmploymentTypeSchema,
  joinedOn: z.string().date(),
  tenureMonths: z.number().int().nonnegative(),
});
export type EmployeeProfile = z.infer<typeof EmployeeProfileSchema>;

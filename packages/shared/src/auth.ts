import { z } from 'zod';
import { RoleSchema } from './roles';
import { EmployeeProfileSchema } from './employee';

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: RoleSchema,
  employeeId: z.string(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const MeResponseSchema = z.object({
  user: AuthUserSchema,
  /** Null when the HRMS has no record for this user (e.g. a service account). */
  profile: EmployeeProfileSchema.nullable(),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

import { z } from 'zod';

export const ROLES = ['employee', 'hr_agent', 'policy_owner', 'hr_admin', 'legal'] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

/** App areas. The web app shows a nav item and the API guards routes using the same map. */
export const FEATURES = ['chat', 'inbox', 'policies', 'compliance', 'quality', 'admin'] as const;
export type Feature = (typeof FEATURES)[number];

/** Who can use which area. Every user is also an employee, so everyone can use chat. */
export const FEATURE_ACCESS: Record<Feature, readonly Role[]> = {
  chat: ROLES,
  inbox: ['hr_agent', 'hr_admin'],
  policies: ['policy_owner', 'hr_admin'],
  compliance: ['legal', 'hr_admin'],
  quality: ['hr_admin'],
  admin: ['hr_admin'],
};

/** Landing page per role: the area that role spends most of its time in. */
export const HOME_FEATURE: Record<Role, Feature> = {
  employee: 'chat',
  hr_agent: 'inbox',
  policy_owner: 'policies',
  legal: 'compliance',
  hr_admin: 'admin',
};

export function canAccess(role: Role, feature: Feature): boolean {
  return FEATURE_ACCESS[feature].includes(role);
}

export function featuresForRole(role: Role): Feature[] {
  return FEATURES.filter((f) => canAccess(role, f));
}

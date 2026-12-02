import { describe, expect, it } from 'vitest';
import { FEATURES, HOME_FEATURE, ROLES, canAccess, featuresForRole } from './roles';

describe('role access', () => {
  it('lets every role use chat', () => {
    for (const role of ROLES) expect(canAccess(role, 'chat')).toBe(true);
  });

  it('limits an employee to chat only', () => {
    expect(featuresForRole('employee')).toEqual(['chat']);
  });

  it('gives hr_admin every area', () => {
    expect(featuresForRole('hr_admin')).toEqual([...FEATURES]);
  });

  it('keeps compliance away from hr_agent and policy_owner', () => {
    expect(canAccess('hr_agent', 'compliance')).toBe(false);
    expect(canAccess('policy_owner', 'compliance')).toBe(false);
  });

  it('sends each role to a home area it can access', () => {
    for (const role of ROLES) expect(canAccess(role, HOME_FEATURE[role])).toBe(true);
  });
});

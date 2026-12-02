import type { EmployeeProfile } from '@hr/shared';

/**
 * Source of employee attributes for personalisation (PRD AI-02).
 * Called live on every request and never cached alongside policy content.
 * Swap MockHrmsAdapter for a Darwinbox/Keka/greytHR adapter without touching callers.
 */
export interface HrmsAdapter {
  getProfile(employeeId: string): Promise<EmployeeProfile | null>;
}

export const HRMS_ADAPTER = Symbol('HRMS_ADAPTER');

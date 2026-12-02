import type { AppliesTo } from '@hr/shared';

/** How narrowly a version is scoped: 0 = everyone, up to 4 = state, grade, type and tenure. */
export function specificity(scope: AppliesTo): number {
  return (
    (scope.states.length ? 1 : 0) +
    (scope.grades.length ? 1 : 0) +
    (scope.employmentTypes.length ? 1 : 0) +
    (scope.minTenureMonths ? 1 : 0)
  );
}

/**
 * When several live versions of the same policy apply to an employee (say a national version and a
 * Maharashtra version), only the most specific one counts: it overrides the general one.
 */
export function keepMostSpecific<T extends { policyId: string; specificity: number }>(candidates: T[]): T[] {
  const best = new Map<string, number>();
  for (const c of candidates) best.set(c.policyId, Math.max(best.get(c.policyId) ?? 0, c.specificity));
  return candidates.filter((c) => c.specificity === best.get(c.policyId));
}

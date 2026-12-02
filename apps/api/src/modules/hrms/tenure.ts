/** Whole months between joinedOn (YYYY-MM-DD) and asOf. Never negative. */
export function tenureInMonths(joinedOn: string, asOf: Date = new Date()): number {
  const [y, m, d] = joinedOn.split('-').map(Number) as [number, number, number];
  let months = (asOf.getUTCFullYear() - y) * 12 + (asOf.getUTCMonth() + 1 - m);
  if (asOf.getUTCDate() < d) months -= 1;
  return Math.max(0, months);
}

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const DATE_TIME = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** "2026-04-01" → "1 Apr 2026". Calendar dates are formatted in UTC so they never shift a day. */
export function formatDate(date: string | null | undefined): string {
  if (!date) return '—';
  return DATE.format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

export function formatDateTime(iso: string): string {
  return DATE_TIME.format(new Date(iso));
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/** "5 min", "3 h", "2 days": how long ago, for queues where waiting time matters. */
export function formatAgo(iso: string, now = Date.now()): string {
  const ms = Math.max(0, now - new Date(iso).getTime());
  if (ms < 60_000) return 'just now';
  const [unit, size] = UNITS.find(([, s]) => ms >= s)!;
  const n = Math.floor(ms / size);
  return unit === 'minute' ? `${n} min` : unit === 'hour' ? `${n} h` : `${n} day${n > 1 ? 's' : ''}`;
}

/** 20 → "1 yr 8 mo". */
export function formatTenure(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest} mo`;
  return rest ? `${years} yr ${rest} mo` : `${years} yr`;
}

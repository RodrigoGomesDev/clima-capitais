const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function assertIsoDate(value: string, label = 'date'): string {
  if (!isIsoDate(value)) throw new Error(`Invalid ${label}: "${value}" (expected YYYY-MM-DD)`);
  return value;
}

/** Calendar date (YYYY-MM-DD) of `now` as seen in `timeZone`. */
export function localDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${assertIsoDate(date)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The last complete calendar day in `timeZone`. */
export function previousDay(now: Date, timeZone: string): string {
  return addDays(localDate(now, timeZone), -1);
}

/** The last day that is over in every one of `timeZones` (the westernmost zone decides). */
export function lastCompleteDay(now: Date, timeZones: readonly string[]): string {
  return timeZones.map((tz) => previousDay(now, tz)).reduce((a, b) => (a < b ? a : b));
}

/** Inclusive list of dates from `from` to `to`. */
export function dateRange(from: string, to: string): string[] {
  assertIsoDate(from, 'from');
  assertIsoDate(to, 'to');
  if (from > to) throw new Error(`Invalid range: ${from} is after ${to}`);
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${assertIsoDate(from)}T00:00:00Z`);
  const b = Date.parse(`${assertIsoDate(to)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

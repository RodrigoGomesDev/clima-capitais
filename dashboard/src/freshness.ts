/**
 * How up to date the lake is, as seen by a visitor right now.
 *
 * The daily workflow is scheduled at 09:17 UTC and loads the previous full day. GitHub queues
 * scheduled runs for hours: snapshots have been committed as late as 20:02 UTC. The page expects a
 * day's snapshot only from 22:00 UTC; before that the day before yesterday still counts as current.
 *
 * This file has no imports on purpose: the pipeline tests import it directly.
 */

/** Hour (UTC) after which the day's run is expected to have committed its snapshot. */
const EXPECTED_BY_UTC_H = 22;

const DAY_MS = 86_400_000;

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The newest day the lake should hold at `now`. */
export function expectedLatest(now: Date): string {
  // The UTC day of the newest run that is already due; that run loads the day before it.
  const due = isoDay(now.getTime() - EXPECTED_BY_UTC_H * 3_600_000);
  return isoDay(Date.parse(`${due}T00:00:00Z`) - DAY_MS);
}

export interface Freshness {
  /** Newest day in the lake (YYYY-MM-DD). */
  latest: string;
  /** Newest day the lake should hold now. */
  expected: string;
  /** Whole days the lake is behind `expected`; 0 when current (never negative). */
  daysBehind: number;
}

export function freshness(latest: string, now: Date): Freshness {
  const expected = expectedLatest(now);
  const diff = Math.round((Date.parse(`${expected}T00:00:00Z`) - Date.parse(`${latest}T00:00:00Z`)) / DAY_MS);
  return { latest, expected, daysBehind: Math.max(0, diff) };
}

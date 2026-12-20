/**
 * How up to date the lake is, as seen by a visitor right now.
 *
 * The daily workflow runs at 09:17 UTC (06:17 in São Paulo) and loads the previous full day, so
 * from then on the newest partition should be "yesterday in São Paulo". GitHub may start a
 * scheduled run late, so the page waits until 12:00 UTC before it expects the new day. Before
 * that, the day before yesterday still counts as current.
 *
 * This file has no imports on purpose: the pipeline tests import it directly.
 */

/** São Paulo has had no daylight saving time since 2019: always UTC-3. */
const SAO_PAULO_OFFSET_H = -3;
/** Hour (UTC) after which today's run is expected to have committed its snapshot. */
const EXPECTED_BY_UTC_H = 12;

const DAY_MS = 86_400_000;

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The newest day the lake should hold at `now`. */
export function expectedLatest(now: Date): string {
  const t = now.getTime();
  const spToday = isoDay(t + SAO_PAULO_OFFSET_H * 3_600_000);
  const runDone = now.getUTCHours() >= EXPECTED_BY_UTC_H;
  const back = runDone ? 1 : 2;
  return isoDay(Date.parse(`${spToday}T00:00:00Z`) - back * DAY_MS);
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

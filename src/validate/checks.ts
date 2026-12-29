import type { City } from '../cities.js';
import { HOURS_PER_DAY, SCHEMA_VERSION } from '../config.js';
import { DailyRow, HourlyRow } from '../contracts.js';
import type { DailyCandidate, HourlyCandidate } from '../normalize.js';
import type { SourceIssue } from './parse.js';

export type Severity = 'error' | 'warn';
export type CheckStatus = 'pass' | 'warn' | 'fail';
export type Category = 'contract' | 'completeness' | 'range' | 'uniqueness' | 'consistency' | 'freshness';

export interface Check {
  id: string;
  category: Category;
  description: string;
  status: CheckStatus;
  observed: string;
  /** A few concrete offending values, so a failing run is debuggable from the summary alone. */
  examples?: string[];
}

export interface QualityReport {
  report_version: 1;
  date: string;
  mode: 'daily' | 'backfill';
  schema_version: number;
  status: 'passed' | 'failed';
  rows: { hourly: number; daily: number };
  summary: { total: number; passed: number; warned: number; failed: number };
  checks: Check[];
}

export interface ValidationInput {
  date: string;
  mode: 'daily' | 'backfill';
  /** Last calendar day that is over in every capital at the time of the run. */
  latestCompleteDate: string;
  cities: readonly City[];
  sourceIssues: readonly SourceIssue[];
  /** Timezone each response reported, keyed by UF, to catch a silently ignored timezone parameter. */
  responseTimezones: ReadonlyMap<string, string>;
  hourly: readonly HourlyCandidate[];
  daily: readonly DailyCandidate[];
}

export interface ValidationResult {
  report: QualityReport;
  hourly: HourlyRow[];
  daily: DailyRow[];
}

/** Plausibility bounds. Brazil has never recorded below -10 °C or above 50 °C at a capital. */
export const RANGES = {
  temperature: { hourly: ['temperature_c'], daily: ['temp_max_c', 'temp_min_c', 'temp_mean_c'], min: -10, max: 50 },
  apparent_temperature: { hourly: ['apparent_temperature_c'], daily: [], min: -20, max: 65 },
  humidity_and_cloud: { hourly: ['relative_humidity_pct', 'cloud_cover_pct'], daily: [], min: 0, max: 100 },
  precipitation: { hourly: ['precipitation_mm'], daily: ['precipitation_mm'], min: 0, max: 500 },
  wind: { hourly: ['wind_speed_kmh'], daily: ['wind_speed_max_kmh'], min: 0, max: 250 },
  pollutants: {
    hourly: ['pm2_5', 'pm10', 'o3', 'no2'],
    daily: ['pm2_5_mean', 'pm2_5_max', 'pm10_mean', 'o3_max', 'no2_mean'],
    min: 0,
    max: 2000,
  },
  aqi: { hourly: ['european_aqi', 'us_aqi'], daily: ['european_aqi_max', 'us_aqi_max'], min: 0, max: 500 },
} as const satisfies Record<
  string,
  { hourly: readonly (keyof HourlyRow)[]; daily: readonly (keyof DailyRow)[]; min: number; max: number }
>;

/** A city may miss a few air-quality hours (warn) but not a quarter of the day (fail). */
export const MIN_AIR_QUALITY_HOURS = 18;
/**
 * The API's daily max/min are taken over a finer series than the hourly samples, so they can be
 * more extreme than any hour (up to 2.2 °C seen in source data), never less extreme beyond rounding.
 */
export const DAILY_BEYOND_HOURLY_C = 4;
export const DAILY_WITHIN_HOURLY_C = 0.15;

const MAX_EXAMPLES = 5;

function make(
  id: string,
  category: Category,
  description: string,
  problems: string[],
  okObserved: string,
  severity: Severity = 'error',
): Check {
  if (problems.length === 0) return { id, category, description, status: 'pass', observed: okObserved };
  return {
    id,
    category,
    description,
    status: severity === 'error' ? 'fail' : 'warn',
    observed: `${problems.length} problem${problems.length === 1 ? '' : 's'}`,
    examples: problems.slice(0, MAX_EXAMPLES),
  };
}

function duplicates(keys: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const k of keys) (seen.has(k) ? dup : seen).add(k);
  return [...dup].sort();
}

export function validateDay(input: ValidationInput): ValidationResult {
  const { date, cities, hourly, daily } = input;
  const checks: Check[] = [];
  const expectedUfs = cities.map((c) => c.uf).sort();

  // --- contract ------------------------------------------------------------------------
  checks.push(
    make(
      'contract.source',
      'contract',
      'Every Open-Meteo response matches the source schema (types, array lengths, timestamps)',
      input.sourceIssues.map((i) => `${i.uf} ${i.source}: ${i.message}`),
      `${cities.length * 2} responses valid`,
    ),
  );

  const tzProblems = cities.flatMap((c) => {
    const got = input.responseTimezones.get(c.uf);
    return got === undefined || got === c.timezone ? [] : [`${c.uf}: asked ${c.timezone}, got ${got}`];
  });
  checks.push(
    make('contract.timezone', 'contract', 'Responses use each capital\'s local timezone', tzProblems, 'all local timezones honoured'),
  );

  const validHourly: HourlyRow[] = [];
  const validDaily: DailyRow[] = [];
  const rowProblems: string[] = [];
  for (const row of hourly) {
    const r = HourlyRow.safeParse(row);
    if (r.success) validHourly.push(r.data);
    else rowProblems.push(`hourly ${row.uf} ${row.time_local}: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join(', ')}`);
  }
  for (const row of daily) {
    const r = DailyRow.safeParse(row);
    if (r.success) validDaily.push(r.data);
    else rowProblems.push(`daily ${row.uf}: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join(', ')}`);
  }
  checks.push(
    make(
      'contract.rows',
      'contract',
      `Rows match the lake contract (schema_version ${SCHEMA_VERSION}, required weather fields present)`,
      rowProblems,
      `${hourly.length + daily.length} rows valid`,
    ),
  );

  // --- completeness --------------------------------------------------------------------
  const presentHourly = new Set(hourly.map((r) => r.uf));
  const presentDaily = new Set(daily.map((r) => r.uf));
  checks.push(
    make(
      'completeness.cities',
      'completeness',
      `All ${cities.length} capitals are present in both hourly and daily data`,
      expectedUfs.flatMap((uf) => [
        ...(presentHourly.has(uf) ? [] : [`${uf}: no hourly rows`]),
        ...(presentDaily.has(uf) ? [] : [`${uf}: no daily row`]),
      ]),
      `${cities.length}/${cities.length} capitals`,
    ),
  );

  const hoursByCity = new Map<string, number>();
  for (const r of hourly) if (r.uf) hoursByCity.set(r.uf, (hoursByCity.get(r.uf) ?? 0) + 1);
  checks.push(
    make(
      'completeness.hours',
      'completeness',
      `Each capital has exactly ${HOURS_PER_DAY} hourly rows for the day`,
      [...hoursByCity].filter(([, n]) => n !== HOURS_PER_DAY).map(([uf, n]) => `${uf}: ${n} hours`),
      `${HOURS_PER_DAY} hours x ${hoursByCity.size} capitals`,
    ),
  );

  const aqGaps = daily
    .filter((r) => (r.aq_hours ?? 0) < HOURS_PER_DAY)
    .map((r) => ({ uf: r.uf ?? '?', hours: r.aq_hours ?? 0 }));
  checks.push(
    make(
      'completeness.air_quality',
      'completeness',
      `Air-quality series have at least ${MIN_AIR_QUALITY_HOURS}/24 hours per capital`,
      aqGaps.filter((g) => g.hours < MIN_AIR_QUALITY_HOURS).map((g) => `${g.uf}: ${g.hours}/24 hours`),
      aqGaps.length ? `${aqGaps.length} capitals with small gaps (>= ${MIN_AIR_QUALITY_HOURS}h)` : 'no gaps',
    ),
  );
  if (aqGaps.length && aqGaps.every((g) => g.hours >= MIN_AIR_QUALITY_HOURS)) {
    checks.push(
      make(
        'completeness.air_quality_gaps',
        'completeness',
        'Air-quality series have no missing hours',
        aqGaps.map((g) => `${g.uf}: ${g.hours}/24 hours`),
        'no gaps',
        'warn',
      ),
    );
  }

  // --- ranges ---------------------------------------------------------------------------
  for (const [name, spec] of Object.entries(RANGES)) {
    const problems: string[] = [];
    const inspect = (label: string, field: string, value: unknown) => {
      if (typeof value === 'number' && (value < spec.min || value > spec.max)) problems.push(`${label} ${field}=${value}`);
    };
    for (const r of hourly) for (const f of spec.hourly) inspect(`${r.uf} ${r.time_local}`, f, r[f]);
    for (const r of daily) for (const f of spec.daily) inspect(`${r.uf} daily`, f, r[f]);
    const fields = [...new Set<string>([...spec.hourly, ...spec.daily])].join(', ');
    checks.push(
      make(`range.${name}`, 'range', `${fields} within [${spec.min}, ${spec.max}]`, problems, 'all values in range'),
    );
  }

  // --- uniqueness -------------------------------------------------------------------------
  checks.push(
    make(
      'uniqueness.hourly',
      'uniqueness',
      'No duplicate (uf, time_local) in hourly rows',
      duplicates(hourly.map((r) => `${r.uf} ${r.time_local}`)),
      `${hourly.length} unique keys`,
    ),
  );
  checks.push(
    make('uniqueness.daily', 'uniqueness', 'No duplicate uf in daily rows', duplicates(daily.map((r) => `${r.uf}`)), `${daily.length} unique keys`),
  );

  // --- consistency --------------------------------------------------------------------------
  const consistency: string[] = [];
  for (const d of daily) {
    const hours = hourly.filter((h) => h.uf === d.uf).map((h) => h.temperature_c).filter((t): t is number => t !== null);
    if (d.temp_max_c !== null && d.temp_min_c !== null && d.temp_max_c < d.temp_min_c) {
      consistency.push(`${d.uf}: temp_max ${d.temp_max_c} < temp_min ${d.temp_min_c}`);
    }
    const agrees = (excess: number) => excess >= -DAILY_WITHIN_HOURLY_C && excess <= DAILY_BEYOND_HOURLY_C;
    if (hours.length && d.temp_max_c !== null && !agrees(d.temp_max_c - Math.max(...hours))) {
      consistency.push(`${d.uf}: daily max ${d.temp_max_c} vs hourly max ${Math.max(...hours)}`);
    }
    if (hours.length && d.temp_min_c !== null && !agrees(Math.min(...hours) - d.temp_min_c)) {
      consistency.push(`${d.uf}: daily min ${d.temp_min_c} vs hourly min ${Math.min(...hours)}`);
    }
  }
  checks.push(
    make(
      'consistency.daily_vs_hourly',
      'consistency',
      `Daily max/min are not inside the hourly range, nor more than ${DAILY_BEYOND_HOURLY_C} °C beyond it`,
      consistency,
      'daily and hourly agree',
    ),
  );

  // --- freshness ----------------------------------------------------------------------------
  checks.push(
    make(
      'freshness.complete_day',
      'freshness',
      'Target day is over in every capital (never today or the future)',
      date > input.latestCompleteDate ? [`${date} is not complete yet (latest complete day ${input.latestCompleteDate})`] : [],
      `${date} is complete`,
    ),
  );
  const lastHour = `${date}T23:00`;
  checks.push(
    make(
      'freshness.last_hour',
      'freshness',
      'Every capital has temperature and US AQI for 23:00, so the source covered the whole day',
      expectedUfs.filter((uf) => {
        const r = hourly.find((h) => h.uf === uf && h.time_local === lastHour);
        return !r || r.temperature_c === null || r.us_aqi === null;
      }).map((uf) => `${uf}: no data at 23:00`),
      'last hour present everywhere',
    ),
  );

  const failed = checks.filter((c) => c.status === 'fail').length;
  const warned = checks.filter((c) => c.status === 'warn').length;
  const report: QualityReport = {
    report_version: 1,
    date,
    mode: input.mode,
    schema_version: SCHEMA_VERSION,
    status: failed ? 'failed' : 'passed',
    rows: { hourly: validHourly.length, daily: validDaily.length },
    summary: { total: checks.length, passed: checks.length - failed - warned, warned, failed },
    checks,
  };

  const sortH = (a: HourlyRow, b: HourlyRow) => a.uf.localeCompare(b.uf) || a.time_local.localeCompare(b.time_local);
  return {
    report,
    hourly: validHourly.sort(sortH),
    daily: validDaily.sort((a, b) => a.uf.localeCompare(b.uf)),
  };
}

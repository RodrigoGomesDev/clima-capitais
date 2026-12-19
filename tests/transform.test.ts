import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { SCHEMA_VERSION } from '../src/config.js';
import type { DailyRow } from '../src/contracts.js';
import { dateRange } from '../src/dates.js';
import { Lake } from '../src/load/lake.js';
import { transform } from '../src/transform/run.js';

const DATES = dateRange('2026-11-01', '2026-12-10'); // 40 days
const LAST = DATES.at(-1) as string;
const cities = CITIES.slice(0, 3); // AC, AL, AP

/** Smooth, predictable series: temp_max = 30 + (day index % 3), pm2_5 = 10 + city offset. */
function dailyRows(date: string, i: number): DailyRow[] {
  return cities.map((c, k) => ({
    schema_version: SCHEMA_VERSION,
    date,
    uf: c.uf,
    city: c.name,
    ibge_code: c.ibgeCode,
    region: c.region,
    temp_max_c: 30 + (i % 3),
    temp_min_c: 20 - k,
    temp_mean_c: 25 + (i % 2),
    precipitation_mm: k,
    wind_speed_max_kmh: 10,
    weather_code: 3,
    // AL gets a pollution spike on the last day
    pm2_5_mean: c.uf === 'AL' && date === LAST ? 80 : 10 + k + (i % 2),
    pm2_5_max: 20,
    pm10_mean: 15,
    o3_max: 60,
    no2_mean: 5,
    european_aqi_max: 30,
    us_aqi_max: 40 + k,
    aq_hours: 24,
  }));
}

describe('transform models', () => {
  let root: string;
  let lake: Lake;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'marts-'));
    lake = await Lake.open(root);
    for (const [i, date] of DATES.entries()) await lake.writePartition('daily', date, dailyRows(date, i));
  });
  afterAll(async () => {
    lake.close();
    await rm(root, { recursive: true, force: true });
  });

  it('runs every model and exports the marts', async () => {
    const result = await transform(lake);
    expect(result.models).toEqual(['00_sources.sql', '10_rolling_7d.sql', '20_anomalies.sql', '30_rankings.sql']);
    expect(result.latestDate).toBe(LAST);
    expect(Object.keys(result.outputs)).toEqual([
      'marts/rolling_7d.parquet',
      'marts/anomalies.parquet',
      'marts/rankings.parquet',
      'marts/latest.json',
    ]);
  });

  it('computes 7-day rolling averages over calendar days', async () => {
    const row = await lake.one<{ temp_mean_7d: number; days_in_window: number }>(
      `SELECT temp_mean_7d, days_in_window::INT AS days_in_window FROM rolling_7d WHERE uf = 'AC' AND date = '${LAST}'`,
    );
    const expected = DATES.slice(-7).map((_, j) => 25 + ((DATES.length - 7 + j) % 2));
    expect(row.days_in_window).toBe(7);
    expect(row.temp_mean_7d).toBeCloseTo(expected.reduce((a, b) => a + b, 0) / 7, 2);

    const first = await lake.one<{ days_in_window: number }>(
      `SELECT days_in_window::INT AS days_in_window FROM rolling_7d WHERE uf = 'AC' AND date = '${DATES[0]}'`,
    );
    expect(first.days_in_window).toBe(1);
  });

  it('flags the spike against the 30-day baseline and nothing else', async () => {
    const flagged = await lake.query<{ uf: string; metric: string; z_score: number; baseline_days: number }>(
      `SELECT uf, metric, z_score, baseline_days::INT AS baseline_days FROM anomalies WHERE date = '${LAST}' AND is_anomaly`,
    );
    expect(flagged).toHaveLength(1);
    expect(flagged[0]).toMatchObject({ uf: 'AL', metric: 'pm2_5_mean', baseline_days: 30 });
    expect(flagged[0]?.z_score).toBeGreaterThan(10);
  });

  it('does not score days without enough baseline', async () => {
    const early = await lake.one<{ scored: number }>(
      `SELECT count(z_score)::INT AS scored FROM anomalies WHERE date < DATE '${DATES[0]}' + INTERVAL 14 DAY`,
    );
    expect(early.scored).toBe(0);
  });

  it('ranks capitals deterministically and writes the latest snapshot JSON', async () => {
    const latest = JSON.parse(await readFile(join(root, 'marts', 'latest.json'), 'utf8')) as {
      date: string;
      history: { first: string; days: number };
      rankings: Record<string, { uf: string; rank: number }[]>;
      anomalies: { uf: string }[];
    };
    expect(latest.date).toBe(LAST);
    expect(latest.history).toEqual({ first: DATES[0], days: 40 });
    expect(latest.rankings.most_polluted_pm2_5?.[0]?.uf).toBe('AL');
    expect(latest.rankings.coldest?.map((r) => r.uf)).toEqual(['AP', 'AL', 'AC']);
    expect(latest.anomalies.map((a) => a.uf)).toEqual(['AL']);
  });

  it('is idempotent: a second transform leaves every output unchanged', async () => {
    const again = await transform(lake);
    expect(Object.values(again.outputs).every((s) => s === 'unchanged')).toBe(true);
  });
});

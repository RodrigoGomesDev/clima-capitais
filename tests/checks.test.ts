import { describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { toDailyRow, toHourlyRows, type DailyCandidate, type HourlyCandidate } from '../src/normalize.js';
import { validateDay, type ValidationInput } from '../src/validate/checks.js';
import { parsePayloads } from '../src/validate/parse.js';
import { renderSummary } from '../src/validate/summary.js';
import { airPayload, weatherPayload } from './support/fixtures.js';

const DATE = '2026-12-05';

function input(mutate?: (h: HourlyCandidate[], d: DailyCandidate[]) => void): ValidationInput {
  const { parsed, issues } = parsePayloads(
    CITIES.map((city) => ({ city, weather: weatherPayload(city, DATE, DATE), air: airPayload(city, DATE, DATE) })),
  );
  const hourly = parsed.flatMap((p) => toHourlyRows(p.city, DATE, p.weather, p.air));
  const daily = parsed.map((p) => toDailyRow(p.city, DATE, p.weather, hourly.filter((h) => h.uf === p.city.uf)));
  mutate?.(hourly, daily);
  return {
    date: DATE,
    mode: 'daily',
    latestCompleteDate: DATE,
    cities: CITIES,
    sourceIssues: issues,
    responseTimezones: new Map(parsed.map((p) => [p.city.uf, p.weather.timezone])),
    hourly,
    daily,
  };
}

const statusOf = (r: ReturnType<typeof validateDay>, id: string) => r.report.checks.find((c) => c.id === id)?.status;

describe('validateDay', () => {
  it('passes clean data and returns sorted rows', () => {
    const r = validateDay(input());
    expect(r.report.status).toBe('passed');
    expect(r.report.summary).toMatchObject({ failed: 0, warned: 0 });
    expect(r.report.summary.total).toBeGreaterThanOrEqual(15);
    expect(r.hourly).toHaveLength(648);
    expect(r.daily.map((d) => d.uf)).toEqual(CITIES.map((c) => c.uf).sort());
  });

  it('fails a temperature outside -10..50 and shows the offending value', () => {
    const r = validateDay(input((h) => (h[3]!.temperature_c = 57.2)));
    expect(r.report.status).toBe('failed');
    const c = r.report.checks.find((x) => x.id === 'range.temperature');
    expect(c?.status).toBe('fail');
    expect(c?.examples?.[0]).toBe('AC 2026-12-05T03:00 temperature_c=57.2');
  });

  it('fails negative pollutant concentrations', () => {
    const r = validateDay(input((h) => (h[10]!.pm10 = -1)));
    expect(statusOf(r, 'range.pollutants')).toBe('fail');
  });

  it('fails when a capital is missing hours or entirely missing', () => {
    const missingHours = validateDay(input((h) => h.splice(0, 2)));
    expect(statusOf(missingHours, 'completeness.hours')).toBe('fail');

    const missingCity = validateDay(input((h, d) => {
      for (let i = h.length - 1; i >= 0; i--) if (h[i]!.uf === 'SP') h.splice(i, 1);
      d.splice(d.findIndex((x) => x.uf === 'SP'), 1);
    }));
    expect(statusOf(missingCity, 'completeness.cities')).toBe('fail');
    expect(missingCity.report.checks.find((c) => c.id === 'completeness.cities')?.examples).toEqual([
      'SP: no hourly rows',
      'SP: no daily row',
    ]);
  });

  it('fails duplicates', () => {
    const r = validateDay(input((h, d) => {
      h.push({ ...h[0]! });
      d.push({ ...d[0]! });
    }));
    expect(statusOf(r, 'uniqueness.hourly')).toBe('fail');
    expect(statusOf(r, 'uniqueness.daily')).toBe('fail');
  });

  it('warns on a few missing air-quality hours but fails on many', () => {
    const few = validateDay(input((_, d) => (d[0]!.aq_hours = 22)));
    expect(few.report.status).toBe('passed');
    expect(statusOf(few, 'completeness.air_quality_gaps')).toBe('warn');
    expect(few.report.summary.warned).toBe(1);

    const many = validateDay(input((_, d) => (d[0]!.aq_hours = 10)));
    expect(statusOf(many, 'completeness.air_quality')).toBe('fail');
  });

  it('fails a day that is not complete yet', () => {
    const r = validateDay({ ...input(), latestCompleteDate: '2026-12-04' });
    expect(statusOf(r, 'freshness.complete_day')).toBe('fail');
  });

  it('fails when the last hour of the day is missing data', () => {
    const r = validateDay(input((h) => (h.find((x) => x.uf === 'RJ' && x.hour === 23)!.us_aqi = null)));
    expect(statusOf(r, 'freshness.last_hour')).toBe('fail');
  });

  it('fails when daily aggregates disagree with the hours', () => {
    const r = validateDay(input((_, d) => (d[0]!.temp_max_c = (d[0]!.temp_max_c ?? 0) + 5)));
    expect(statusOf(r, 'consistency.daily_vs_hourly')).toBe('fail');
  });

  it('accepts daily extremes beyond the hourly samples, as the source reports them', () => {
    // Real source day: daily max 25.1 against an hourly max of 23.4.
    const r = validateDay(input((h, d) => {
      const temps = h.filter((x) => x.uf === d[0]!.uf).map((x) => x.temperature_c!);
      d[0]!.temp_max_c = Math.max(...temps) + 1.7;
      d[0]!.temp_min_c = Math.min(...temps) - 2.2;
    }));
    expect(statusOf(r, 'consistency.daily_vs_hourly')).toBe('pass');
  });

  it('fails a daily max below the hourly series', () => {
    const r = validateDay(input((h, d) => {
      d[0]!.temp_max_c = Math.max(...h.filter((x) => x.uf === d[0]!.uf).map((x) => x.temperature_c!)) - 1;
    }));
    expect(statusOf(r, 'consistency.daily_vs_hourly')).toBe('fail');
  });

  it('fails the row contract and excludes the bad row', () => {
    const r = validateDay(input((h) => (h[0]!.wind_speed_kmh = null)));
    expect(statusOf(r, 'contract.rows')).toBe('fail');
    expect(r.hourly).toHaveLength(647);
  });

  it('fails when the API ignored the requested timezone', () => {
    const base = input();
    const r = validateDay({ ...base, responseTimezones: new Map([...base.responseTimezones, ['AM', 'GMT']]) });
    expect(statusOf(r, 'contract.timezone')).toBe('fail');
  });

  it('renders a job summary with failing checks first', () => {
    const r = validateDay(input((h) => (h[3]!.temperature_c = 57.2)));
    const md = renderSummary([r.report]);
    expect(md).toMatch(/^## Data quality FAILED for 1 of 1 day/);
    const lines = md.split('\n').filter((l) => l.startsWith('| FAIL') || l.startsWith('| PASS'));
    expect(lines[0]).toContain('range.temperature');
    expect(md).toContain('temperature_c=57.2');
  });

  it('produces the same report for the same input (no timestamps)', () => {
    expect(validateDay(input()).report).toEqual(validateDay(input()).report);
  });
});

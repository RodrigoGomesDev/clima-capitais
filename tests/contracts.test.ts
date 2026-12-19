import { describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { AirQualityResponse, HourlyRow, WeatherResponse } from '../src/contracts.js';
import { toDailyRow, toHourlyRows } from '../src/normalize.js';
import { parsePayloads } from '../src/validate/parse.js';
import { airPayload, weatherPayload } from './support/fixtures.js';

const city = CITIES[0]!;
const DAY = '2026-12-05';

describe('source contracts', () => {
  it('accept a well-formed payload', () => {
    expect(WeatherResponse.safeParse(weatherPayload(city, DAY, DAY)).success).toBe(true);
    expect(AirQualityResponse.safeParse(airPayload(city, DAY, DAY)).success).toBe(true);
  });

  it('reject series whose length does not match time', () => {
    const w = weatherPayload(city, DAY, DAY);
    (w.hourly.temperature_2m as number[]).pop();
    const r = WeatherResponse.safeParse(w);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/has 23 values, time has 24/);
  });

  it('reject a missing variable and a malformed timestamp', () => {
    const a = airPayload(city, DAY, DAY);
    delete a.hourly.us_aqi;
    expect(AirQualityResponse.safeParse(a).success).toBe(false);

    const w = weatherPayload(city, DAY, DAY);
    (w.hourly.time as string[])[0] = '2026-12-05 00:00';
    expect(WeatherResponse.safeParse(w).success).toBe(false);
  });

  it('parsePayloads drops a broken city and reports why', () => {
    const good = { city, weather: weatherPayload(city, DAY, DAY), air: airPayload(city, DAY, DAY) };
    const bad = { city: CITIES[1]!, weather: { error: true, reason: 'nope' }, air: airPayload(CITIES[1]!, DAY, DAY) };
    const { parsed, issues } = parsePayloads([good, bad]);
    expect(parsed.map((p) => p.city.uf)).toEqual(['AC']);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ uf: 'AL', source: 'weather' });
  });
});

describe('normalization and lake contract', () => {
  const { parsed } = parsePayloads([
    { city, weather: weatherPayload(city, '2026-12-04', '2026-12-06'), air: airPayload(city, '2026-12-04', '2026-12-06') },
  ]);
  const p = parsed[0]!;

  it('slices exactly one local day out of a multi-day response', () => {
    const rows = toHourlyRows(p.city, DAY, p.weather, p.air);
    expect(rows).toHaveLength(24);
    expect(rows.map((r) => r.hour)).toEqual([...Array(24).keys()]);
    expect(rows.every((r) => r.time_local?.startsWith(DAY) && r.date === DAY)).toBe(true);
    for (const r of rows) expect(HourlyRow.safeParse(r).success).toBe(true);
  });

  it('joins air quality by timestamp, leaving gaps as nulls', () => {
    const air = structuredClone(p.air);
    const idx = air.hourly.time.indexOf(`${DAY}T05:00`);
    air.hourly.time.splice(idx, 1);
    for (const k of ['pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide', 'european_aqi', 'us_aqi'] as const) air.hourly[k].splice(idx, 1);
    const rows = toHourlyRows(p.city, DAY, p.weather, air);
    expect(rows[5]).toMatchObject({ hour: 5, pm2_5: null, us_aqi: null });
    expect(rows[6]?.pm2_5).toBe(p.air.hourly.pm2_5[idx + 1]);
    expect(toDailyRow(p.city, DAY, p.weather, rows).aq_hours).toBe(23);
  });

  it('aggregates air quality per day (mean rounded to 0.1, max)', () => {
    const rows = toHourlyRows(p.city, DAY, p.weather, p.air);
    const daily = toDailyRow(p.city, DAY, p.weather, rows);
    const pm = rows.map((r) => r.pm2_5 as number);
    expect(daily.pm2_5_max).toBe(Math.max(...pm));
    expect(daily.pm2_5_mean).toBe(Math.round((pm.reduce((a, b) => a + b, 0) / 24) * 10) / 10);
    expect(daily.aq_hours).toBe(24);
  });

  it('rejects rows with a null required weather field', () => {
    const [row] = toHourlyRows(p.city, DAY, p.weather, p.air);
    expect(HourlyRow.safeParse({ ...row, temperature_c: null }).success).toBe(false);
    expect(HourlyRow.safeParse({ ...row, extra: 1 }).success).toBe(false);
    expect(HourlyRow.safeParse({ ...row, pm2_5: null }).success).toBe(true);
  });
});

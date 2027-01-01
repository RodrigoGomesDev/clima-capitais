import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { Lake } from '../src/load/lake.js';
import { metarUrl, parseMetarCsv, toObservedRows } from '../src/observe/metar.js';
import { daysToObserve, observe } from '../src/observe/observe.js';
import { distanceKm, STATIONS } from '../src/observe/stations.js';
import { runPipeline } from '../src/pipeline.js';
import { fakeOpenMeteo } from './support/fixtures.js';

const city = (uf: string) => CITIES.find((c) => c.uf === uf)!;
const station = (uf: string) => STATIONS.find((s) => s.uf === uf)!;
const csv = (...lines: string[]) => ['station,valid,tmpc,dwpc,sknt', ...lines].join('\n');

describe('stations', () => {
  it('has one station per capital, each near it', () => {
    expect(STATIONS.map((s) => s.uf).sort()).toEqual(CITIES.map((c) => c.uf).sort());
    for (const s of STATIONS) expect(distanceKm(city(s.uf), s), s.icao).toBeLessThan(40);
  });
});

describe('METAR reports', () => {
  it('asks for UTC days that cover the local window', () => {
    const url = new URL(metarUrl('SBRB', '2026-12-31', '2026-12-31'));
    expect(url.searchParams.getAll('data')).toEqual(['tmpc', 'dwpc', 'sknt']);
    expect([url.searchParams.get('year2'), url.searchParams.get('month2'), url.searchParams.get('day2')]).toEqual(['2027', '1', '2']);
  });

  it('assigns each report to the local hour of the capital', () => {
    // Rio Branco is UTC-5: 04:00 UTC on the 2nd is 23:00 on the 1st.
    const reports = parseMetarCsv(csv('SBRB,2026-12-01 04:00,20,19,0', 'SBRB,2026-12-01 05:00,21,19,10', 'SBRB,2026-12-02 04:00,26,22,0'), 'SBRB');
    const rows = toObservedRows(city('AC'), station('AC'), reports, '2026-12-01');
    expect(rows.map((r) => [r.time_local, r.temperature_c, r.wind_speed_kmh])).toEqual([
      ['2026-12-01T00:00', 21, 18.5],
      ['2026-12-01T23:00', 26, 0],
    ]);
  });

  it('takes the report closest to the hour and nulls implausible readings', () => {
    const reports = parseMetarCsv(csv('SBSP,2026-12-01 14:55,24,18,4', 'SBSP,2026-12-01 15:00,25,18,4', 'SBSP,2026-12-01 16:00,88,18,4', 'SBSP,2026-12-01 17:30,25,18,4'), 'SBSP');
    const rows = toObservedRows(city('SP'), station('SP'), reports, '2026-12-01');
    expect(rows.map((r) => [r.hour, r.temperature_c])).toEqual([[12, 25], [13, null]]);
  });

  it('rejects a response that is not the expected CSV', () => {
    expect(() => parseMetarCsv('<html>slow down</html>', 'SBSP')).toThrow(/unexpected CSV header/);
    expect(() => parseMetarCsv(csv('SBSP,2026-12-01 15:00,warm,18,4'), 'SBSP')).toThrow(/not a number/);
  });
});

describe('observe', () => {
  const DATE = '2026-12-18';
  const cities = [city('SP')];
  let root: string;
  let lake: Lake;

  /** A station that reads 2 degrees below the model at every local hour. */
  const stationFetch = async (hours: number) => {
    const model = await lake.query<{ utc: string; t: number; w: number }>(
      `SELECT strftime(time_local - to_seconds(utc_offset_seconds), '%Y-%m-%d %H:%M') AS utc, temperature_c AS t, wind_speed_kmh AS w
       FROM ${lake.glob('hourly')} WHERE uf = 'SP' ORDER BY time_local LIMIT ${hours}`,
    );
    const body = csv(...model.map((r) => `SBSP,${r.utc},${(r.t - 2).toFixed(2)},10,${(r.w / 1.852).toFixed(2)}`));
    return () => Promise.resolve(new Response(body));
  };
  const run = async (hours: number) => observe(lake, { dates: [DATE], cities, http: { fetch: await stationFetch(hours) } });

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'observe-'));
    await runPipeline({
      root, from: DATE, to: DATE, mode: 'daily', now: new Date('2026-12-19T09:17:00Z'), cities, http: { fetch: fakeOpenMeteo(cities).fetch },
    });
    lake = await Lake.open(root);
  });
  afterAll(async () => {
    lake.close();
    await rm(root, { recursive: true, force: true });
  });

  it('writes the observations and scores the model against them', async () => {
    expect(await daysToObserve(root)).toEqual([DATE]);
    expect(await run(24)).toEqual({ partitions: { [DATE]: 'created' }, verification: 'created' });
    const row = await lake.one<Record<string, unknown>>(`SELECT * FROM '${join(root, 'marts', 'verification.parquet')}'`);
    expect(row).toMatchObject({ uf: 'SP', city: 'São Paulo', station: 'SBSP', temp_hours: 24, temp_bias_c: 2, temp_mae_c: 2, temp_mse: 4 });
  });

  it('changes nothing when run again, and keeps a day a station stopped returning', async () => {
    expect(await run(24)).toEqual({ partitions: { [DATE]: 'unchanged' }, verification: 'unchanged' });
    expect((await run(3)).partitions).toEqual({ [DATE]: 'kept' });
    expect((await run(0)).partitions).toEqual({ [DATE]: 'kept' });
  });
});

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { Lake, partitionPath } from '../src/load/lake.js';
import { toDailyRow, toHourlyRows } from '../src/normalize.js';
import { parsePayloads } from '../src/validate/parse.js';
import { validateDay } from '../src/validate/checks.js';
import { airPayload, weatherPayload } from './support/fixtures.js';

const DATE = '2026-12-10';

function rowsFor(seed: number) {
  const { parsed } = parsePayloads(
    CITIES.map((city) => ({ city, weather: weatherPayload(city, DATE, DATE, seed), air: airPayload(city, DATE, DATE, seed) })),
  );
  const hourly = parsed.flatMap((p) => toHourlyRows(p.city, DATE, p.weather, p.air));
  const daily = parsed.map((p) => toDailyRow(p.city, DATE, p.weather, hourly.filter((h) => h.uf === p.city.uf)));
  const result = validateDay({
    date: DATE,
    mode: 'daily',
    latestCompleteDate: DATE,
    cities: CITIES,
    sourceIssues: [],
    responseTimezones: new Map(parsed.map((p) => [p.city.uf, p.weather.timezone])),
    hourly,
    daily,
  });
  expect(result.report.status).toBe('passed');
  return result;
}

describe('Lake (idempotent Parquet partitions)', () => {
  let root: string;
  let lake: Lake;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-'));
    lake = await Lake.open(root);
  });
  afterEach(async () => {
    lake.close();
    await rm(root, { recursive: true, force: true });
  });

  it('writes Hive-partitioned files that read back with the partition key', async () => {
    const { hourly, daily } = rowsFor(1);
    const h = await lake.writePartition('hourly', DATE, hourly);
    const d = await lake.writePartition('daily', DATE, daily);
    expect(h).toMatchObject({ status: 'created', rows: 27 * 24, path: partitionPath(root, 'hourly', DATE) });
    expect(d).toMatchObject({ status: 'created', rows: 27 });

    const [row] = await lake.query<{ n: number; days: number; first: string }>(
      `SELECT count(*)::INT AS n, count(DISTINCT date)::INT AS days, min(date)::VARCHAR AS first FROM ${lake.glob('hourly')}`,
    );
    expect(row).toEqual({ n: 648, days: 1, first: DATE });
  });

  it('re-running the same day produces byte-identical files and no duplicates', async () => {
    const first = rowsFor(1);
    const a = await lake.writePartition('hourly', DATE, first.hourly);
    const again = rowsFor(1);
    const b = await lake.writePartition('hourly', DATE, again.hourly);
    expect(b.status).toBe('unchanged');
    expect(b.sha256).toBe(a.sha256);

    const [{ n, keys }] = await lake.query<{ n: number; keys: number }>(
      `SELECT count(*)::INT AS n, count(DISTINCT (uf, time_local))::INT AS keys FROM ${lake.glob('hourly')}`,
    );
    expect(n).toBe(648);
    expect(keys).toBe(648);
    expect(await readdir(join(root, 'hourly', `date=${DATE}`))).toEqual(['part.parquet']);
  });

  it('input order does not change the bytes', async () => {
    const { daily } = rowsFor(1);
    const a = await lake.writePartition('daily', DATE, daily);
    const b = await lake.writePartition('daily', DATE, [...daily].reverse());
    expect(b.status).toBe('unchanged');
    expect(b.sha256).toBe(a.sha256);
  });

  it('replaces a partition when the source data changes', async () => {
    const a = await lake.writePartition('daily', DATE, rowsFor(1).daily);
    const b = await lake.writePartition('daily', DATE, rowsFor(2).daily);
    expect(b.status).toBe('updated');
    expect(b.sha256).not.toBe(a.sha256);
    const [{ n }] = await lake.query<{ n: number }>(`SELECT count(*)::INT AS n FROM ${lake.glob('daily')}`);
    expect(n).toBe(27);
  });

  it('refuses rows that belong to another partition', async () => {
    const { daily } = rowsFor(1);
    await expect(lake.writePartition('daily', '2026-12-11', daily)).rejects.toThrow(/cannot go into partition/);
  });
});

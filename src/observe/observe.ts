import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CITIES, type City } from '../cities.js';
import { HTTP_DEFAULTS } from '../config.js';
import { ObservedRow } from '../contracts.js';
import { getText, type HttpOptions } from '../extract/http.js';
import { promote, type WriteStatus } from '../load/files.js';
import { PARQUET_OPTIONS, partitionPath, sqlString, type Lake } from '../load/lake.js';
import { partitionDates } from '../manifest.js';
import { SQL_DIR } from '../transform/run.js';
import { metarUrl, parseMetarCsv, toObservedRows, type Report } from './metar.js';
import { distanceKm, STATIONS } from './stations.js';

/** The newest days are fetched again on every run: stations can report late. */
const REFRESH_DAYS = 2;
/** The free service asks clients to go one request at a time. */
const PAUSE_MS = 1_000;

/** Lake days with no observations yet, plus the newest ones. */
export async function daysToObserve(root: string): Promise<string[]> {
  const loaded = await partitionDates(root, 'hourly');
  const observed = new Set(await partitionDates(root, 'observed'));
  return loaded.filter((d, i) => !observed.has(d) || i >= loaded.length - REFRESH_DAYS);
}

export interface ObserveOptions {
  dates: readonly string[];
  cities?: readonly City[];
  http?: HttpOptions;
  log?: (message: string) => void;
}

export interface ObserveResult {
  partitions: Record<string, WriteStatus | 'kept'>;
  verification: WriteStatus | 'skipped';
}

async function rowCount(lake: Lake, file: string): Promise<number> {
  if (!existsSync(file)) return 0;
  return (await lake.one<{ n: number }>(`SELECT num_rows::INT AS n FROM parquet_file_metadata(${sqlString(file)})`)).n;
}

/** Rebuild `marts/verification.parquet` from every observed partition. */
async function verify(lake: Lake, cities: readonly City[]): Promise<WriteStatus | 'skipped'> {
  if (!(await partitionDates(lake.root, 'observed')).length) return 'skipped';
  const stations = cities.map((city) => {
    const station = STATIONS.find((s) => s.uf === city.uf)!;
    return `(${sqlString(city.uf)}, ${distanceKm(city, station).toFixed(1)})`;
  });
  await lake.connection.run(`CREATE OR REPLACE TABLE stations AS SELECT uf, distance_km::DOUBLE AS distance_km FROM (VALUES ${stations.join(', ')}) t(uf, distance_km)`);
  await lake.connection.run(`CREATE OR REPLACE VIEW hourly AS SELECT * FROM ${lake.glob('hourly')}`);
  await lake.connection.run(`CREATE OR REPLACE VIEW observed AS SELECT * FROM ${lake.glob('observed')}`);
  await lake.connection.run(await readFile(join(SQL_DIR, 'verification.sql'), 'utf8'));
  const target = join(lake.root, 'marts', 'verification.parquet');
  const tmp = `${target}.tmp`;
  await lake.connection.run(`COPY (SELECT * FROM verification) TO ${sqlString(tmp)} (${PARQUET_OPTIONS})`);
  return (await promote(tmp, target)).status;
}

/**
 * Fetch the airport observations of `dates`, write `observed/date=…` partitions and rebuild the
 * verification mart. Nothing is written unless every station answered, and a partition is never
 * replaced by one with fewer rows (a station that temporarily returns nothing).
 */
export async function observe(lake: Lake, options: ObserveOptions): Promise<ObserveResult> {
  const cities = options.cities ?? CITIES;
  const log = options.log ?? (() => undefined);
  const sleep = options.http?.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const dates = [...options.dates].sort();
  const partitions: ObserveResult['partitions'] = {};

  if (dates.length) {
    const reports = new Map<string, Report[]>();
    for (const [i, city] of cities.entries()) {
      const { icao } = STATIONS.find((s) => s.uf === city.uf)!;
      if (i > 0) await sleep(PAUSE_MS);
      const csv = await getText(metarUrl(icao, dates[0]!, dates.at(-1)!), { userAgent: HTTP_DEFAULTS.observationUserAgent, ...options.http });
      reports.set(city.uf, parseMetarCsv(csv, icao));
      log(`observed ${city.uf} ${icao}: ${reports.get(city.uf)!.length} reports`);
    }

    for (const date of dates) {
      const rows = cities.flatMap((city) => toObservedRows(city, STATIONS.find((s) => s.uf === city.uf)!, reports.get(city.uf)!, date));
      rows.forEach((r) => ObservedRow.parse(r));
      if (rows.length === 0 || rows.length < (await rowCount(lake, partitionPath(lake.root, 'observed', date)))) {
        partitions[date] = 'kept';
        continue;
      }
      partitions[date] = (await lake.writePartition('observed', date, rows)).status;
    }
  }

  return { partitions, verification: await verify(lake, cities) };
}

import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { CITIES } from './cities.js';
import { SCHEMA_VERSION } from './config.js';
import { sha256File, writeJsonIfChanged, type WriteStatus } from './load/files.js';
import { partitionPath, sqlString, type Dataset, type Lake } from './load/lake.js';
import { buildBadge } from './validate/badge.js';
import type { QualityReport } from './validate/checks.js';

export interface PartitionEntry {
  date: string;
  path: string;
  rows: number;
  bytes: number;
  sha256: string;
}

export async function partitionDates(root: string, dataset: Dataset): Promise<string[]> {
  const dir = join(root, dataset);
  if (!existsSync(dir)) return [];
  return (await readdir(dir))
    .map((d) => /^date=(\d{4}-\d{2}-\d{2})$/.exec(d)?.[1])
    .filter((d): d is string => d !== undefined && existsSync(partitionPath(root, dataset, d)))
    .sort();
}

async function describePartitions(lake: Lake, dataset: Dataset): Promise<PartitionEntry[]> {
  const out: PartitionEntry[] = [];
  for (const date of await partitionDates(lake.root, dataset)) {
    const file = partitionPath(lake.root, dataset, date);
    const { rows } = await lake.one<{ rows: number }>(
      `SELECT num_rows::INT AS rows FROM parquet_file_metadata(${sqlString(file)})`,
    );
    out.push({
      date,
      path: `${dataset}/date=${date}/part.parquet`,
      rows,
      bytes: (await stat(file)).size,
      sha256: await sha256File(file),
    });
  }
  return out;
}

export async function readReports(root: string): Promise<QualityReport[]> {
  const dir = join(root, 'quality');
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf8')) as QualityReport));
}

/**
 * `manifest.json` is the lake's table of contents. Static hosting cannot list directories, so the
 * dashboard reads it to know which Parquet URLs to hand to DuckDB-WASM. It holds no timestamps:
 * it changes only when the data does.
 */
export async function writeManifest(lake: Lake): Promise<Record<string, WriteStatus>> {
  const hourly = await describePartitions(lake, 'hourly');
  const daily = await describePartitions(lake, 'daily');
  const reports = await readReports(lake.root);

  const manifest = {
    schema_version: SCHEMA_VERSION,
    source: {
      name: 'Open-Meteo',
      url: 'https://open-meteo.com/',
      license: 'CC BY 4.0',
      apis: ['Forecast API (past days)', 'Air Quality API (CAMS)'],
    },
    latest_date: daily.at(-1)?.date ?? null,
    cities: CITIES.map((c) => ({ uf: c.uf, name: c.name, ibge_code: c.ibgeCode, region: c.region, timezone: c.timezone, latitude: c.latitude, longitude: c.longitude })),
    datasets: { hourly, daily },
    marts: ['marts/rolling_7d.parquet', 'marts/anomalies.parquet', 'marts/rankings.parquet', 'marts/latest.json'],
  };

  const history = [...reports]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 60)
    .map((r) => ({
      date: r.date,
      mode: r.mode,
      status: r.status,
      rows: r.rows.hourly + r.rows.daily,
      ...r.summary,
      not_passing: r.checks.filter((c) => c.status !== 'pass').map((c) => ({ id: c.id, status: c.status, observed: c.observed })),
    }));

  return {
    'manifest.json': await writeJsonIfChanged(join(lake.root, 'manifest.json'), manifest),
    'marts/quality_history.json': await writeJsonIfChanged(join(lake.root, 'marts', 'quality_history.json'), history),
    'marts/badge.json': await writeJsonIfChanged(join(lake.root, 'marts', 'badge.json'), buildBadge(reports)),
  };
}

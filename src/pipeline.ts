import { join } from 'node:path';
import { CITIES, type City } from './cities.js';
import { OPEN_METEO } from './config.js';
import { addDays, dateRange, lastCompleteDay } from './dates.js';
import { extract, type ExtractOptions } from './extract/openMeteo.js';
import { writeJsonIfChanged, type WriteStatus } from './load/files.js';
import { Lake, type PartitionWrite } from './load/lake.js';
import { partitionDates, writeManifest } from './manifest.js';
import { toDailyRow, toHourlyRows } from './normalize.js';
import { transform } from './transform/run.js';
import { validateDay, type QualityReport } from './validate/checks.js';
import { parsePayloads } from './validate/parse.js';

export interface RunOptions {
  root: string;
  from: string;
  to: string;
  mode: 'daily' | 'backfill';
  now?: Date;
  /** Days to load within [from, to]; every day of the window by default. */
  dates?: readonly string[];
  /** Day that decides `ok`; by default every loaded day has to pass. */
  required?: string;
  cities?: readonly City[];
  http?: ExtractOptions;
  log?: (message: string) => void;
}

export interface RunResult {
  ok: boolean;
  reports: QualityReport[];
  partitions: PartitionWrite[];
  outputs: Record<string, WriteStatus>;
  rowsLoaded: number;
  checksPassed: number;
  checksTotal: number;
}

/** Days to catch up are limited to what the source still serves, with a margin for the run itself. */
const CATCH_UP_DAYS = OPEN_METEO.maxPastDays - 2;

/**
 * Days a scheduled run loads when its target is `target`: the target itself and every earlier day,
 * from the start of the lake, that a skipped or failed run left without a partition.
 */
export async function pendingDays(root: string, target: string): Promise<string[]> {
  const loaded = new Set(await partitionDates(root, 'daily'));
  const [first] = [...loaded].sort();
  if (!first || first >= target) return [target];
  const oldest = addDays(target, -CATCH_UP_DAYS);
  return dateRange(first > oldest ? first : oldest, target).filter((d) => d === target || !loaded.has(d));
}

/**
 * Extract → validate → load → transform for every day in [from, to].
 *
 * A day is loaded only if all of its error-level checks pass; its quality report is written
 * either way. The run fails if any day failed, so the scheduled workflow never commits a bad
 * snapshot.
 */
export async function runPipeline(options: RunOptions): Promise<RunResult> {
  const cities = options.cities ?? CITIES;
  const log = options.log ?? (() => undefined);
  const now = options.now ?? new Date();
  const latestCompleteDate = lastCompleteDay(now, cities.map((c) => c.timezone));
  const dates = options.dates ?? dateRange(options.from, options.to);

  log(`extract: ${cities.length} capitals, ${options.from}..${options.to}`);
  const raw = await extract(cities, { from: options.from, to: options.to }, { ...options.http, log });

  const { parsed, issues } = parsePayloads(raw);
  const timezones = new Map(parsed.flatMap((p) => [[p.city.uf, p.weather.timezone] as const]));
  for (const p of parsed) if (p.air.timezone !== p.weather.timezone) timezones.set(p.city.uf, p.air.timezone);

  const lake = await Lake.open(options.root);
  try {
    const reports: QualityReport[] = [];
    const partitions: PartitionWrite[] = [];
    const outputs: Record<string, WriteStatus> = {};

    for (const date of dates) {
      const hourly = parsed.flatMap((p) => toHourlyRows(p.city, date, p.weather, p.air));
      const daily = parsed.map((p) => toDailyRow(p.city, date, p.weather, hourly.filter((h) => h.uf === p.city.uf)));
      const result = validateDay({
        date,
        mode: options.mode,
        latestCompleteDate,
        cities,
        sourceIssues: issues,
        responseTimezones: timezones,
        hourly,
        daily,
      });
      reports.push(result.report);
      outputs[`quality/${date}.json`] = await writeJsonIfChanged(join(options.root, 'quality', `${date}.json`), result.report);

      const { passed, total } = result.report.summary;
      if (result.report.status === 'failed') {
        log(`validate ${date}: FAILED (${result.report.summary.failed} failing checks), not loaded`);
        continue;
      }
      log(`validate ${date}: ${passed}/${total} checks passed`);
      partitions.push(await lake.writePartition('hourly', date, result.hourly));
      partitions.push(await lake.writePartition('daily', date, result.daily));
    }

    for (const p of partitions) log(`load ${p.dataset}/date=${p.date}: ${p.rows} rows, ${p.status}`);

    const t = await transform(lake);
    Object.assign(outputs, t.outputs);
    Object.assign(outputs, await writeManifest(lake));
    log(`transform: ${t.models.length} models, latest date ${t.latestDate ?? 'none'}`);

    return {
      ok: reports.every((r) => r.status === 'passed' || (options.required !== undefined && r.date !== options.required)),
      reports,
      partitions,
      outputs,
      rowsLoaded: partitions.reduce((n, p) => n + p.rows, 0),
      checksPassed: reports.reduce((n, r) => n + r.summary.passed, 0),
      checksTotal: reports.reduce((n, r) => n + r.summary.total, 0),
    };
  } finally {
    lake.close();
  }
}

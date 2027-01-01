import type { City } from '../cities.js';
import { OBSERVED_SCHEMA_VERSION, type ObservedRow } from '../contracts.js';
import { addDays } from '../dates.js';
import type { Station } from './stations.js';

const METAR_URL = 'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py';
const HEADER = 'station,valid,tmpc,dwpc,sknt';
const KMH_PER_KNOT = 1.852;
const HOUR_MS = 3_600_000;
/** A routine report counts for the full hour it is this close to. */
const MAX_OFFSET_MS = 10 * 60_000;

export interface Report {
  /** Observation time, epoch ms (UTC). */
  at: number;
  temperature_c: number | null;
  dewpoint_c: number | null;
  wind_speed_kmh: number | null;
}

/** Routine METARs of one station covering every local hour of [from, to] in any Brazilian zone. */
export function metarUrl(icao: string, from: string, to: string): string {
  const p = new URLSearchParams({ station: icao, tz: 'Etc/UTC', format: 'onlycomma', missing: 'empty', report_type: '3' });
  for (const field of ['tmpc', 'dwpc', 'sknt']) p.append('data', field);
  // The end date is exclusive, and local midnight falls up to five hours after UTC midnight.
  const bounds = [['1', from], ['2', addDays(to, 2)]] as const;
  for (const [n, date] of bounds) {
    p.set(`year${n}`, date.slice(0, 4));
    p.set(`month${n}`, String(Number(date.slice(5, 7))));
    p.set(`day${n}`, String(Number(date.slice(8, 10))));
  }
  return `${METAR_URL}?${p.toString()}`;
}

/** Source contract of the CSV. A different layout, or a value that is not a number, is rejected. */
export function parseMetarCsv(csv: string, icao: string): Report[] {
  const [header, ...lines] = csv.trim().split('\n').map((l) => l.trim());
  if (header !== HEADER) throw new Error(`${icao}: unexpected CSV header "${(header ?? '').slice(0, 80)}"`);
  return lines.filter(Boolean).map((line) => {
    const cells = line.split(',');
    const at = Date.parse(`${cells[1]?.replace(' ', 'T')}:00Z`);
    if (cells.length !== 5 || cells[0] !== icao || Number.isNaN(at)) throw new Error(`${icao}: malformed CSV line "${line}"`);
    const num = (cell: string | undefined) => {
      if (!cell) return null;
      const v = Number(cell);
      if (!Number.isFinite(v)) throw new Error(`${icao}: not a number in "${line}"`);
      return v;
    };
    const knots = num(cells[4]);
    return { at, temperature_c: num(cells[2]), dewpoint_c: num(cells[3]), wind_speed_kmh: knots === null ? null : Math.round(knots * KMH_PER_KNOT * 10) / 10 };
  });
}

// Building a formatter is far more expensive than using one, and a backfill formats every report of every day.
const formatters = new Map<string, Intl.DateTimeFormat>();

function localHour(at: number, timeZone: string): string {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, format);
  }
  const parts = format.formatToParts(new Date(at));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:00`;
}

const within = (v: number | null, min: number, max: number) => (v !== null && v >= min && v <= max ? v : null);

/**
 * One row per local hour of `date` that has a report: the one closest to the full hour.
 * Physically implausible readings (station faults happen) become null.
 */
export function toObservedRows(city: City, station: Station, reports: readonly Report[], date: string): ObservedRow[] {
  const best = new Map<string, { offset: number; report: Report }>();
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  for (const report of reports) {
    const hour = Math.round(report.at / HOUR_MS) * HOUR_MS;
    const offset = Math.abs(report.at - hour);
    // Local days of Brazilian zones lie within [00:00, 29:00) UTC of the same date.
    if (offset > MAX_OFFSET_MS || hour < midnightUtc || hour >= midnightUtc + 29 * HOUR_MS) continue;
    const time = localHour(hour, city.timezone);
    if (!time.startsWith(`${date}T`)) continue;
    const current = best.get(time);
    if (!current || offset < current.offset) best.set(time, { offset, report });
  }
  return [...best].sort(([a], [b]) => a.localeCompare(b)).flatMap(([time, { report }]) => {
    const temperature_c = within(report.temperature_c, -10, 50);
    const wind_speed_kmh = within(report.wind_speed_kmh, 0, 250);
    if (temperature_c === null && wind_speed_kmh === null) return [];
    return [{
      schema_version: OBSERVED_SCHEMA_VERSION,
      date,
      uf: city.uf,
      station: station.icao,
      time_local: time,
      hour: Number(time.slice(11, 13)),
      temperature_c,
      dewpoint_c: within(report.dewpoint_c, -30, 40),
      wind_speed_kmh,
    }];
  });
}

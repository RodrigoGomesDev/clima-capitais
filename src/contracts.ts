import { z } from 'zod';
import { AIR_HOURLY, SCHEMA_VERSION, WEATHER_DAILY, WEATHER_HOURLY } from './config.js';

/* ------------------------------------------------------------------------------------------
 * Source contracts: what we accept from Open-Meteo. Anything else is rejected before it can
 * reach the lake. Values may be null (the API uses null for missing model output).
 * ---------------------------------------------------------------------------------------- */

const series = z.array(z.number().nullable());
const localHour = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'expected local time YYYY-MM-DDTHH:mm');
const localDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

function sameLength(block: Record<string, unknown[]>, ctx: z.core.$RefinementCtx) {
  const n = block.time?.length ?? 0;
  for (const [key, values] of Object.entries(block)) {
    if (values.length !== n) {
      ctx.addIssue({ code: 'custom', path: [key], message: `has ${values.length} values, time has ${n}` });
    }
  }
}

const keysOf = <T extends Record<string, string>>(m: T) => Object.keys(m) as (keyof T & string)[];

const seriesShape = <K extends string>(keys: K[]) =>
  Object.fromEntries(keys.map((k) => [k, series])) as Record<K, typeof series>;

const envelope = {
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  utc_offset_seconds: z.number().int().min(-18 * 3600).max(18 * 3600),
  timezone: z.string().min(1),
};

export const WeatherResponse = z.object({
  ...envelope,
  hourly: z.object({ time: z.array(localHour), ...seriesShape(keysOf(WEATHER_HOURLY)) }).superRefine(sameLength),
  daily: z.object({ time: z.array(localDay), ...seriesShape(keysOf(WEATHER_DAILY)) }).superRefine(sameLength),
});
export type WeatherResponse = z.infer<typeof WeatherResponse>;

export const AirQualityResponse = z.object({
  ...envelope,
  hourly: z.object({ time: z.array(localHour), ...seriesShape(keysOf(AIR_HOURLY)) }).superRefine(sameLength),
});
export type AirQualityResponse = z.infer<typeof AirQualityResponse>;

/* ------------------------------------------------------------------------------------------
 * Lake contracts: the rows we write. Weather variables are required; air-quality variables
 * are nullable because the CAMS model occasionally has gaps, and the quality checks decide
 * how many gaps are acceptable.
 * ---------------------------------------------------------------------------------------- */

const uf = z.string().regex(/^[A-Z]{2}$/);
const num = z.number().finite();
const nullableNum = num.nullable();

export const HourlyRow = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  date: localDay,
  uf,
  city: z.string().min(1),
  ibge_code: z.number().int().min(1_000_000).max(9_999_999),
  time_local: localHour,
  hour: z.number().int().min(0).max(23),
  utc_offset_seconds: z.number().int(),
  temperature_c: num,
  relative_humidity_pct: num,
  apparent_temperature_c: num,
  precipitation_mm: num,
  wind_speed_kmh: num,
  cloud_cover_pct: num,
  weather_code: z.number().int().min(0).max(99),
  pm2_5: nullableNum,
  pm10: nullableNum,
  o3: nullableNum,
  no2: nullableNum,
  european_aqi: nullableNum,
  us_aqi: nullableNum,
});
export type HourlyRow = z.infer<typeof HourlyRow>;

export const DailyRow = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  date: localDay,
  uf,
  city: z.string().min(1),
  ibge_code: z.number().int().min(1_000_000).max(9_999_999),
  region: z.enum(['N', 'NE', 'CO', 'SE', 'S']),
  temp_max_c: num,
  temp_min_c: num,
  temp_mean_c: num,
  precipitation_mm: num,
  wind_speed_max_kmh: num,
  weather_code: z.number().int().min(0).max(99),
  pm2_5_mean: nullableNum,
  pm2_5_max: nullableNum,
  pm10_mean: nullableNum,
  o3_max: nullableNum,
  no2_mean: nullableNum,
  european_aqi_max: nullableNum,
  us_aqi_max: nullableNum,
  aq_hours: z.number().int().min(0).max(24),
});
export type DailyRow = z.infer<typeof DailyRow>;

/** Airport observations (METAR), versioned apart from the model rows. */
export const OBSERVED_SCHEMA_VERSION = 1;

export const ObservedRow = z.strictObject({
  schema_version: z.literal(OBSERVED_SCHEMA_VERSION),
  date: localDay,
  uf,
  station: z.string().regex(/^[A-Z]{4}$/),
  time_local: localHour,
  hour: z.number().int().min(0).max(23),
  temperature_c: nullableNum,
  dewpoint_c: nullableNum,
  wind_speed_kmh: nullableNum,
});
export type ObservedRow = z.infer<typeof ObservedRow>;

export const OBSERVED_COLUMNS = [
  ['schema_version', 'SMALLINT'],
  ['uf', 'VARCHAR'],
  ['station', 'VARCHAR'],
  ['time_local', 'TIMESTAMP'],
  ['hour', 'TINYINT'],
  ['temperature_c', 'DOUBLE'],
  ['dewpoint_c', 'DOUBLE'],
  ['wind_speed_kmh', 'DOUBLE'],
] as const satisfies readonly (readonly [keyof ObservedRow, string])[];

/** Column order and DuckDB types for the Parquet files. Order matters for byte-identical output. */
export const HOURLY_COLUMNS = [
  ['schema_version', 'SMALLINT'],
  ['uf', 'VARCHAR'],
  ['city', 'VARCHAR'],
  ['ibge_code', 'INTEGER'],
  ['time_local', 'TIMESTAMP'],
  ['hour', 'TINYINT'],
  ['utc_offset_seconds', 'INTEGER'],
  ['temperature_c', 'DOUBLE'],
  ['relative_humidity_pct', 'DOUBLE'],
  ['apparent_temperature_c', 'DOUBLE'],
  ['precipitation_mm', 'DOUBLE'],
  ['wind_speed_kmh', 'DOUBLE'],
  ['cloud_cover_pct', 'DOUBLE'],
  ['weather_code', 'SMALLINT'],
  ['pm2_5', 'DOUBLE'],
  ['pm10', 'DOUBLE'],
  ['o3', 'DOUBLE'],
  ['no2', 'DOUBLE'],
  ['european_aqi', 'DOUBLE'],
  ['us_aqi', 'DOUBLE'],
] as const satisfies readonly (readonly [keyof HourlyRow, string])[];

export const DAILY_COLUMNS = [
  ['schema_version', 'SMALLINT'],
  ['uf', 'VARCHAR'],
  ['city', 'VARCHAR'],
  ['ibge_code', 'INTEGER'],
  ['region', 'VARCHAR'],
  ['temp_max_c', 'DOUBLE'],
  ['temp_min_c', 'DOUBLE'],
  ['temp_mean_c', 'DOUBLE'],
  ['precipitation_mm', 'DOUBLE'],
  ['wind_speed_max_kmh', 'DOUBLE'],
  ['weather_code', 'SMALLINT'],
  ['pm2_5_mean', 'DOUBLE'],
  ['pm2_5_max', 'DOUBLE'],
  ['pm10_mean', 'DOUBLE'],
  ['o3_max', 'DOUBLE'],
  ['no2_mean', 'DOUBLE'],
  ['european_aqi_max', 'DOUBLE'],
  ['us_aqi_max', 'DOUBLE'],
  ['aq_hours', 'TINYINT'],
] as const satisfies readonly (readonly [keyof DailyRow, string])[];

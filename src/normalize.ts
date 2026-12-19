import type { City } from './cities.js';
import { SCHEMA_VERSION, type AIR_HOURLY, type WEATHER_DAILY, type WEATHER_HOURLY } from './config.js';
import type { AirQualityResponse, DailyRow, HourlyRow, WeatherResponse } from './contracts.js';

/** Rows before the lake contract is enforced: any value may still be null. */
export type Nullable<T> = { [K in keyof T]: T[K] | null };
export type HourlyCandidate = Nullable<HourlyRow>;
export type DailyCandidate = Nullable<DailyRow>;

const round1 = (x: number) => Math.round(x * 10) / 10;

function mean(values: (number | null)[]): number | null {
  const xs = values.filter((v): v is number => v !== null);
  return xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

function max(values: (number | null)[]): number | null {
  const xs = values.filter((v): v is number => v !== null);
  return xs.length ? Math.max(...xs) : null;
}

/**
 * Turn one city's weather + air-quality responses into the hourly rows of a single local day.
 * Weather drives the hour grid; air quality is joined on the local timestamp, so a missing
 * air-quality hour becomes nulls instead of shifting values.
 */
export function toHourlyRows(city: City, date: string, weather: WeatherResponse, air: AirQualityResponse): HourlyCandidate[] {
  const airIndex = new Map(air.hourly.time.map((t, i) => [t, i]));
  const rows: HourlyCandidate[] = [];

  weather.hourly.time.forEach((time, i) => {
    if (!time.startsWith(`${date}T`)) return;
    const w = (key: keyof typeof WEATHER_HOURLY) => weather.hourly[key][i] ?? null;
    const j = airIndex.get(time);
    const a = (key: keyof typeof AIR_HOURLY) => (j === undefined ? null : (air.hourly[key][j] ?? null));
    const weatherCode = w('weather_code');

    rows.push({
      schema_version: SCHEMA_VERSION,
      date,
      uf: city.uf,
      city: city.name,
      ibge_code: city.ibgeCode,
      time_local: time,
      hour: Number(time.slice(11, 13)),
      utc_offset_seconds: weather.utc_offset_seconds,
      temperature_c: w('temperature_2m'),
      relative_humidity_pct: w('relative_humidity_2m'),
      apparent_temperature_c: w('apparent_temperature'),
      precipitation_mm: w('precipitation'),
      wind_speed_kmh: w('wind_speed_10m'),
      cloud_cover_pct: w('cloud_cover'),
      weather_code: weatherCode === null ? null : Math.round(weatherCode),
      pm2_5: a('pm2_5'),
      pm10: a('pm10'),
      o3: a('ozone'),
      no2: a('nitrogen_dioxide'),
      european_aqi: a('european_aqi'),
      us_aqi: a('us_aqi'),
    });
  });

  return rows;
}

/** One row per city and day: the API's daily weather aggregates plus air quality aggregated from the hours. */
export function toDailyRow(city: City, date: string, weather: WeatherResponse, hourly: HourlyCandidate[]): DailyCandidate {
  const i = weather.daily.time.indexOf(date);
  const d = (key: keyof typeof WEATHER_DAILY) => (i < 0 ? null : (weather.daily[key][i] ?? null));
  const col = <K extends keyof HourlyCandidate>(k: K) => hourly.map((r) => r[k] as number | null);
  const weatherCode = d('weather_code');

  return {
    schema_version: SCHEMA_VERSION,
    date,
    uf: city.uf,
    city: city.name,
    ibge_code: city.ibgeCode,
    region: city.region,
    temp_max_c: d('temperature_2m_max'),
    temp_min_c: d('temperature_2m_min'),
    temp_mean_c: d('temperature_2m_mean'),
    precipitation_mm: d('precipitation_sum'),
    wind_speed_max_kmh: d('wind_speed_10m_max'),
    weather_code: weatherCode === null ? null : Math.round(weatherCode),
    pm2_5_mean: mean(col('pm2_5')),
    pm2_5_max: max(col('pm2_5')),
    pm10_mean: mean(col('pm10')),
    o3_max: max(col('o3')),
    no2_mean: mean(col('no2')),
    european_aqi_max: max(col('european_aqi')),
    us_aqi_max: max(col('us_aqi')),
    aq_hours: hourly.filter((r) => r.pm2_5 !== null && r.us_aqi !== null).length,
  };
}

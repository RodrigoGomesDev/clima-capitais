/**
 * Version of the row layout written to Parquet. Stored in every row as `schema_version`.
 * See "Schema evolution" in the README before changing it.
 */
export const SCHEMA_VERSION = 1;

/** Reference zone that decides which calendar day a run targets. */
export const RUN_TIMEZONE = 'America/Sao_Paulo';

export const HOURS_PER_DAY = 24;

export const OPEN_METEO = {
  forecastUrl: 'https://api.open-meteo.com/v1/forecast',
  airQualityUrl: 'https://air-quality-api.open-meteo.com/v1/air-quality',
  /** Forecast and air-quality APIs keep roughly 92 past days available. */
  maxPastDays: 92,
} as const;

/** Variables requested from the forecast API, mapped to our column names. */
export const WEATHER_HOURLY = {
  temperature_2m: 'temperature_c',
  relative_humidity_2m: 'relative_humidity_pct',
  apparent_temperature: 'apparent_temperature_c',
  precipitation: 'precipitation_mm',
  wind_speed_10m: 'wind_speed_kmh',
  cloud_cover: 'cloud_cover_pct',
  weather_code: 'weather_code',
} as const;

export const WEATHER_DAILY = {
  temperature_2m_max: 'temp_max_c',
  temperature_2m_min: 'temp_min_c',
  temperature_2m_mean: 'temp_mean_c',
  precipitation_sum: 'precipitation_mm',
  wind_speed_10m_max: 'wind_speed_max_kmh',
  weather_code: 'weather_code',
} as const;

export const AIR_HOURLY = {
  pm2_5: 'pm2_5',
  pm10: 'pm10',
  ozone: 'o3',
  nitrogen_dioxide: 'no2',
  european_aqi: 'european_aqi',
  us_aqi: 'us_aqi',
} as const;

export const HTTP_DEFAULTS = {
  timeoutMs: 20_000,
  maxAttempts: 5,
  baseDelayMs: 500,
  maxDelayMs: 15_000,
  concurrency: 4,
  userAgent: 'clima-capitais/0.1 (+https://github.com/RodrigoGomesDev/clima-capitais)',
  observationUserAgent: 'clima-capitais/0.1',
} as const;

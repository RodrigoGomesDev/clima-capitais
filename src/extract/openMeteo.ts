import type { City } from '../cities.js';
import { AIR_HOURLY, HTTP_DEFAULTS, OPEN_METEO, WEATHER_DAILY, WEATHER_HOURLY } from '../config.js';
import { mapLimit } from './concurrency.js';
import { getJson, type HttpOptions } from './http.js';

export interface DateWindow {
  from: string;
  to: string;
}

function params(city: City, window: DateWindow): URLSearchParams {
  return new URLSearchParams({
    latitude: city.latitude.toFixed(4),
    longitude: city.longitude.toFixed(4),
    timezone: city.timezone,
    start_date: window.from,
    end_date: window.to,
  });
}

export function weatherUrl(city: City, window: DateWindow): string {
  const p = params(city, window);
  p.set('hourly', Object.keys(WEATHER_HOURLY).join(','));
  p.set('daily', Object.keys(WEATHER_DAILY).join(','));
  return `${OPEN_METEO.forecastUrl}?${p.toString()}`;
}

export function airQualityUrl(city: City, window: DateWindow): string {
  const p = params(city, window);
  p.set('hourly', Object.keys(AIR_HOURLY).join(','));
  return `${OPEN_METEO.airQualityUrl}?${p.toString()}`;
}

/** Raw, not yet validated payloads for one city. Validation happens in the validate stage. */
export interface RawCityPayload {
  city: City;
  weather: unknown;
  air: unknown;
}

export interface ExtractOptions extends HttpOptions {
  concurrency?: number;
  log?: (message: string) => void;
}

/**
 * Fetch weather and air quality for every city over one date window (a single day for the
 * daily run, a whole range for backfills: one request per city and API either way).
 */
export async function extract(cities: readonly City[], window: DateWindow, options: ExtractOptions = {}): Promise<RawCityPayload[]> {
  const log = options.log ?? (() => undefined);
  const http: HttpOptions = {
    ...options,
    onRetry: (info) => {
      log(`retry ${info.attempt} in ${info.delayMs} ms: ${info.reason} (${info.url.split('?')[0] ?? ''})`);
      options.onRetry?.(info);
    },
  };
  return mapLimit(cities, options.concurrency ?? HTTP_DEFAULTS.concurrency, async (city) => {
    const weather = await getJson(weatherUrl(city, window), http);
    const air = await getJson(airQualityUrl(city, window), http);
    log(`fetched ${city.uf} ${city.name}`);
    return { city, weather, air };
  });
}

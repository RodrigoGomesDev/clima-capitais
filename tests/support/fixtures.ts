import type { City } from '../../src/cities.js';
import { AIR_HOURLY, WEATHER_DAILY, WEATHER_HOURLY } from '../../src/config.js';
import { dateRange } from '../../src/dates.js';

/** Small deterministic pseudo-random generator so fixtures are stable across runs. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const hoursOf = (dates: string[]) => dates.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`));

/** A realistic Open-Meteo forecast payload for `city` over [from, to]. */
export function weatherPayload(city: City, from: string, to: string, seed = 1) {
  const r = rng(seed + city.ibgeCode);
  const dates = dateRange(from, to);
  const time = hoursOf(dates);
  const temperature = time.map((_, i) => Math.round((22 + 6 * Math.sin(((i % 24) - 9) / 24 * 2 * Math.PI) + r() * 2) * 10) / 10);
  const hourly: Record<string, unknown[]> = { time };
  for (const key of Object.keys(WEATHER_HOURLY)) hourly[key] = time.map(() => Math.round(r() * 300) / 10);
  hourly.temperature_2m = temperature;
  hourly.apparent_temperature = temperature.map((t) => Math.round((t + 1.5) * 10) / 10);
  hourly.relative_humidity_2m = time.map(() => Math.round(50 + r() * 50));
  hourly.cloud_cover = time.map(() => Math.round(r() * 100));
  hourly.weather_code = time.map(() => [0, 1, 2, 3, 61, 95][Math.floor(r() * 6)]);

  const daily: Record<string, unknown[]> = { time: dates };
  for (const key of Object.keys(WEATHER_DAILY)) daily[key] = dates.map(() => 0);
  dates.forEach((_, d) => {
    const day = temperature.slice(d * 24, d * 24 + 24);
    (daily.temperature_2m_max as number[])[d] = Math.max(...day);
    (daily.temperature_2m_min as number[])[d] = Math.min(...day);
    (daily.temperature_2m_mean as number[])[d] = Math.round((day.reduce((a, b) => a + b, 0) / 24) * 10) / 10;
    (daily.precipitation_sum as number[])[d] = Math.round(r() * 200) / 10;
    (daily.wind_speed_10m_max as number[])[d] = Math.round(r() * 300) / 10;
    (daily.weather_code as number[])[d] = 3;
  });

  return { latitude: city.latitude, longitude: city.longitude, utc_offset_seconds: -10800, timezone: city.timezone, hourly, daily };
}

export function airPayload(city: City, from: string, to: string, seed = 1) {
  const r = rng(seed * 7 + city.ibgeCode);
  const time = hoursOf(dateRange(from, to));
  const hourly: Record<string, unknown[]> = { time };
  for (const key of Object.keys(AIR_HOURLY)) hourly[key] = time.map(() => Math.round(r() * 400) / 10);
  hourly.us_aqi = time.map(() => Math.round(20 + r() * 60));
  hourly.european_aqi = time.map(() => Math.round(10 + r() * 50));
  return { latitude: city.latitude, longitude: city.longitude, utc_offset_seconds: -10800, timezone: city.timezone, hourly };
}

/** A fetch double that answers Open-Meteo URLs from the fixtures above. */
export function fakeOpenMeteo(cities: readonly City[], seed = 1) {
  const calls: string[] = [];
  const fetch = (input: string): Promise<Response> => {
    calls.push(input);
    const url = new URL(input);
    const lat = Number(url.searchParams.get('latitude'));
    const city = cities.find((c) => Math.abs(c.latitude - lat) < 1e-3);
    if (!city) return Promise.resolve(new Response('unknown city', { status: 400 }));
    const from = url.searchParams.get('start_date') ?? '';
    const to = url.searchParams.get('end_date') ?? '';
    const body = url.hostname.startsWith('air-quality') ? airPayload(city, from, to, seed) : weatherPayload(city, from, to, seed);
    return Promise.resolve(Response.json(body));
  };
  return { fetch, calls };
}

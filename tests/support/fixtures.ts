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

const r1 = (x: number) => Math.round(x * 10) / 10;
const hoursOf = (date: string) => Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);

/** Values depend only on (seed, city, date), so a one-day request returns the same numbers as a range. */
const dayRng = (seed: number, city: City, date: string, salt: number) =>
  rng(seed * 7919 + city.ibgeCode + Number(date.replaceAll('-', '')) * 31 + salt);

/** A realistic Open-Meteo forecast payload for `city` over [from, to]. */
export function weatherPayload(city: City, from: string, to: string, seed = 1) {
  const dates = dateRange(from, to);
  const hourly: Record<string, unknown[]> = { time: dates.flatMap(hoursOf) };
  for (const key of Object.keys(WEATHER_HOURLY)) hourly[key] = [];
  const daily: Record<string, unknown[]> = { time: dates };
  for (const key of Object.keys(WEATHER_DAILY)) daily[key] = [];
  const push = (block: Record<string, unknown[]>, key: string, v: unknown) => block[key]?.push(v);

  for (const date of dates) {
    const r = dayRng(seed, city, date, 1);
    const temps = Array.from({ length: 24 }, (_, h) => r1(22 + 6 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + r() * 2));
    for (const [h, t] of temps.entries()) {
      push(hourly, 'temperature_2m', t);
      push(hourly, 'apparent_temperature', r1(t + 1.5));
      push(hourly, 'relative_humidity_2m', Math.round(50 + r() * 50));
      push(hourly, 'precipitation', h % 6 === 0 ? r1(r() * 3) : 0);
      push(hourly, 'wind_speed_10m', r1(r() * 30));
      push(hourly, 'cloud_cover', Math.round(r() * 100));
      push(hourly, 'weather_code', [0, 1, 2, 3, 61, 95][Math.floor(r() * 6)]);
    }
    push(daily, 'temperature_2m_max', Math.max(...temps));
    push(daily, 'temperature_2m_min', Math.min(...temps));
    push(daily, 'temperature_2m_mean', r1(temps.reduce((a, b) => a + b, 0) / 24));
    push(daily, 'precipitation_sum', r1(r() * 20));
    push(daily, 'wind_speed_10m_max', r1(r() * 30));
    push(daily, 'weather_code', 3);
  }

  return { latitude: city.latitude, longitude: city.longitude, utc_offset_seconds: -10800, timezone: city.timezone, hourly, daily };
}

export function airPayload(city: City, from: string, to: string, seed = 1) {
  const dates = dateRange(from, to);
  const hourly: Record<string, unknown[]> = { time: dates.flatMap(hoursOf) };
  for (const key of Object.keys(AIR_HOURLY)) hourly[key] = [];
  for (const date of dates) {
    const r = dayRng(seed, city, date, 2);
    for (let h = 0; h < 24; h++) {
      hourly.pm2_5?.push(r1(5 + r() * 30));
      hourly.pm10?.push(r1(8 + r() * 40));
      hourly.ozone?.push(r1(r() * 120));
      hourly.nitrogen_dioxide?.push(r1(r() * 40));
      hourly.european_aqi?.push(Math.round(10 + r() * 50));
      hourly.us_aqi?.push(Math.round(20 + r() * 60));
    }
  }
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

import { describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { airQualityUrl, extract, weatherUrl } from '../src/extract/openMeteo.js';
import { fakeOpenMeteo } from './support/fixtures.js';

const sp = CITIES.find((c) => c.uf === 'SP');
if (!sp) throw new Error('SP missing');

describe('Open-Meteo extractor', () => {
  it('builds forecast and air-quality URLs for a local-day window', () => {
    const w = new URL(weatherUrl(sp, { from: '2026-12-01', to: '2026-12-02' }));
    expect(w.origin + w.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(Object.fromEntries(w.searchParams)).toMatchObject({
      latitude: '-23.5505',
      longitude: '-46.6333',
      timezone: 'America/Sao_Paulo',
      start_date: '2026-12-01',
      end_date: '2026-12-02',
      hourly: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,cloud_cover,weather_code',
    });
    expect(w.searchParams.get('daily')).toContain('temperature_2m_max');

    const a = new URL(airQualityUrl(sp, { from: '2026-12-01', to: '2026-12-01' }));
    expect(a.hostname).toBe('air-quality-api.open-meteo.com');
    expect(a.searchParams.get('hourly')).toBe('pm2_5,pm10,ozone,nitrogen_dioxide,european_aqi,us_aqi');
  });

  it('fetches both APIs for every capital with mocked HTTP', async () => {
    const api = fakeOpenMeteo(CITIES);
    const out = await extract(CITIES, { from: '2026-12-01', to: '2026-12-01' }, { fetch: api.fetch, concurrency: 3 });
    expect(out).toHaveLength(27);
    expect(api.calls).toHaveLength(54);
    expect(out.map((o) => o.city.uf)).toEqual(CITIES.map((c) => c.uf));
    expect(out[0]?.weather).toMatchObject({ timezone: 'America/Rio_Branco' });
  });

  it('surfaces a non-retryable API error', async () => {
    const api = fakeOpenMeteo([]); // knows no city → 400
    await expect(extract([sp], { from: '2026-12-01', to: '2026-12-01' }, { fetch: api.fetch })).rejects.toThrow(/HTTP 400/);
  });
});

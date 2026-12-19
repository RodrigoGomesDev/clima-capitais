import type { City } from '../cities.js';
import { AirQualityResponse, WeatherResponse } from '../contracts.js';
import type { RawCityPayload } from '../extract/openMeteo.js';

export interface ParsedCityPayload {
  city: City;
  weather: WeatherResponse;
  air: AirQualityResponse;
}

export interface SourceIssue {
  uf: string;
  source: 'weather' | 'air_quality';
  message: string;
}

function describe(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues
    .slice(0, 3)
    .map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`)
    .join('; ');
}

/** Enforce the source contracts. Cities whose payloads break the contract are dropped and reported. */
export function parsePayloads(raw: readonly RawCityPayload[]): { parsed: ParsedCityPayload[]; issues: SourceIssue[] } {
  const parsed: ParsedCityPayload[] = [];
  const issues: SourceIssue[] = [];
  for (const { city, weather, air } of raw) {
    const w = WeatherResponse.safeParse(weather);
    const a = AirQualityResponse.safeParse(air);
    if (!w.success) issues.push({ uf: city.uf, source: 'weather', message: describe(w.error) });
    if (!a.success) issues.push({ uf: city.uf, source: 'air_quality', message: describe(a.error) });
    if (w.success && a.success) parsed.push({ city, weather: w.data, air: a.data });
  }
  return { parsed, issues };
}

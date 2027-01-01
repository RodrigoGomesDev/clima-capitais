export interface Bin {
  max: number;
  color: string;
  label: string;
  /** Text color with enough contrast on top of `color`. */
  ink: string;
}

export interface Scale {
  id: Metric;
  title: string;
  column: 'us_aqi_max' | 'pm2_5_mean' | 'temp_max_c';
  unit: string;
  note: string;
  bins: Bin[];
}

export type Metric = 'aqi' | 'pm25' | 'temp';

const DARK = '#17212b';
const LIGHT = '#ffffff';

/** US EPA AQI categories, in a softened palette that still reads green → maroon. */
export const SCALES: Record<Metric, Scale> = {
  aqi: {
    id: 'aqi',
    title: 'US AQI (daily max)',
    column: 'us_aqi_max',
    unit: '',
    note: 'US EPA Air Quality Index, highest hourly value of the day.',
    bins: [
      { max: 50, color: '#a9d4b1', label: 'Good', ink: DARK },
      { max: 100, color: '#f0d77b', label: 'Moderate', ink: DARK },
      { max: 150, color: '#efa15c', label: 'Sensitive groups', ink: DARK },
      { max: 200, color: '#d3573f', label: 'Unhealthy', ink: LIGHT },
      { max: 300, color: '#953b68', label: 'Very unhealthy', ink: LIGHT },
      { max: Infinity, color: '#5c2240', label: 'Hazardous', ink: LIGHT },
    ],
  },
  pm25: {
    id: 'pm25',
    title: 'PM2.5 (daily mean)',
    column: 'pm2_5_mean',
    unit: 'µg/m³',
    note: 'Fine particulate matter. The WHO 24-hour guideline is 15 µg/m³.',
    bins: [
      { max: 5, color: '#dcebf5', label: '≤ 5', ink: DARK },
      { max: 10, color: '#b3d3ea', label: '5–10', ink: DARK },
      { max: 15, color: '#7fb2d8', label: '10–15', ink: DARK },
      { max: 25, color: '#4a8cc2', label: '15–25', ink: LIGHT },
      { max: 50, color: '#1f66a0', label: '25–50', ink: LIGHT },
      { max: Infinity, color: '#123f66', label: '> 50', ink: LIGHT },
    ],
  },
  temp: {
    id: 'temp',
    title: 'Max temperature',
    column: 'temp_max_c',
    unit: '°C',
    note: 'Daily maximum 2 m air temperature of the local day; can exceed the highest hourly value.',
    bins: [
      { max: 22, color: '#fdebd6', label: '≤ 22', ink: DARK },
      { max: 26, color: '#f8c99b', label: '22–26', ink: DARK },
      { max: 30, color: '#f0a065', label: '26–30', ink: DARK },
      { max: 33, color: '#dd7340', label: '30–33', ink: DARK },
      { max: 36, color: '#b5482a', label: '33–36', ink: LIGHT },
      { max: Infinity, color: '#7f2d1b', label: '> 36', ink: LIGHT },
    ],
  },
};

export function binFor(scale: Scale, value: number | null | undefined): Bin | undefined {
  if (value === null || value === undefined || Number.isNaN(value)) return undefined;
  return scale.bins.find((b) => value <= b.max);
}

/** Tile-grid cartogram of Brazil: [column, row] per UF, roughly where each state sits. */
export const TILE_POSITIONS: Record<string, [number, number]> = {
  RR: [1, 0], AP: [2, 0],
  AM: [1, 1], PA: [2, 1], MA: [3, 1], CE: [4, 1], RN: [5, 1],
  AC: [0, 2], RO: [1, 2], TO: [2, 2], PI: [3, 2], PE: [4, 2], PB: [5, 2],
  MT: [1, 3], GO: [2, 3], BA: [3, 3], SE: [4, 3], AL: [5, 3],
  MS: [1, 4], DF: [2, 4], MG: [3, 4], ES: [4, 4],
  PR: [1, 5], SP: [2, 5], RJ: [3, 5],
  SC: [1, 6],
  RS: [1, 7],
};

export const METRIC_LABELS: Record<string, string> = {
  temp_max_c: 'Max temperature',
  temp_min_c: 'Min temperature',
  pm2_5_mean: 'PM2.5 mean',
  o3_max: 'Ozone max',
  us_aqi_max: 'US AQI max',
};

export const METRIC_UNITS: Record<string, string> = {
  temp_max_c: '°C',
  temp_min_c: '°C',
  pm2_5_mean: 'µg/m³',
  o3_max: 'µg/m³',
  us_aqi_max: '',
};

export const RANKING_LABELS: Record<string, { title: string; unit: string }> = {
  most_polluted_pm2_5: { title: 'Most polluted (PM2.5 mean)', unit: 'µg/m³' },
  highest_us_aqi: { title: 'Highest US AQI', unit: '' },
  hottest: { title: 'Hottest (max)', unit: '°C' },
  coldest: { title: 'Coldest (min)', unit: '°C' },
  wettest: { title: 'Wettest (rain)', unit: 'mm' },
};

export const fmt = (v: unknown, digits = 1): string =>
  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits).replace(/\.0+$/, '') : '–';

export function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function shortDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

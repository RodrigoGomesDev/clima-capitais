import type { Lake } from '../db';
import type { CityInfo } from '../types';
import { useQuery } from '../useQuery';
import { ChartLegend, LineChart, type Band, type Series } from './LineChart';
import { SqlPeek } from './SqlPeek';

const WARM = '#d1603d';
const OCEAN = '#1a72b0';
const CONTEXT = '#9aa3a9';

const TEMP_BAND: Band = { low: 'temp_min_c', high: 'temp_max_c', color: WARM, label: 'Daily min–max' };
const TEMP_SERIES: Series[] = [{ key: 'temp_mean_7d', label: '7-day mean', color: WARM, width: 2.5 }];
const AQI_SERIES: Series[] = [{ key: 'us_aqi_max', label: 'Daily max', color: '#7a4a8c' }];
const PM_SERIES: Series[] = [
  { key: 'pm2_5_mean', label: 'Daily mean', color: CONTEXT, width: 1.5 },
  { key: 'pm2_5_mean_7d', label: '7-day average', color: OCEAN, width: 2.5 },
];

const sqlFor = (uf: string) => `SELECT d.date::VARCHAR AS date,
       d.temp_min_c, d.temp_max_c, r.temp_mean_7d,
       d.pm2_5_mean, r.pm2_5_mean_7d, d.us_aqi_max
FROM daily AS d
JOIN rolling_7d AS r USING (date, uf)
WHERE d.uf = '${uf}'
ORDER BY d.date`;

export function CityPanel({ lake, city, cities, onSelect }: { lake: Lake | undefined; city: string; cities: CityInfo[]; onSelect: (uf: string) => void }) {
  const { result, error, loading } = useQuery(lake, sqlFor(city));
  const rows = result?.rows ?? [];
  const info = cities.find((c) => c.uf === city);
  const days = rows.length;

  return (
    <section className="panel panel-city" aria-labelledby="city-title">
      <header className="panel-head">
        <h2 id="city-title">{info?.name ?? city}, {days} days</h2>
        <label className="select">
          <span className="visually-hidden">Capital</span>
          <select value={city} onChange={(e) => onSelect(e.target.value)}>
            {[...cities].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((c) => (
              <option key={c.uf} value={c.uf}>{c.name} ({c.uf})</option>
            ))}
          </select>
        </label>
      </header>
      <p className="panel-note">{info ? `${info.region} region · local time ${info.timezone.replace('America/', '').replace('_', ' ')} · IBGE ${info.ibge_code}` : ''}</p>

      <div className={`charts${loading ? ' is-loading' : ''}`}>
        <figure>
          <figcaption>
            <span>Temperature, °C</span>
            <ChartLegend series={TEMP_SERIES} band={TEMP_BAND} />
          </figcaption>
          <LineChart rows={rows} x="date" series={TEMP_SERIES} band={TEMP_BAND} unit="°C" ariaLabel={`Daily temperature in ${info?.name ?? city}`} />
        </figure>
        <figure>
          <figcaption>
            <span>PM2.5, µg/m³</span>
            <ChartLegend series={PM_SERIES} />
          </figcaption>
          <LineChart
            rows={rows}
            x="date"
            series={PM_SERIES}
            unit="µg/m³"
            guide={{ value: 15, label: 'WHO 24h guideline' }}
            ariaLabel={`Daily PM2.5 in ${info?.name ?? city}`}
          />
        </figure>
        <figure>
          <figcaption>
            <span>US AQI, daily max</span>
          </figcaption>
          <LineChart
            rows={rows}
            x="date"
            series={AQI_SERIES}
            unit=""
            height={170}
            guide={{ value: 100, label: 'Moderate / sensitive groups' }}
            ariaLabel={`Daily maximum US AQI in ${info?.name ?? city}`}
          />
        </figure>
      </div>
      <SqlPeek result={result} error={error} />
    </section>
  );
}

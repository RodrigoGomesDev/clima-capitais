import { useState } from 'react';
import type { Lake } from '../db';
import { binFor, fmt, SCALES, TILE_POSITIONS, type Metric } from '../scales';
import { useQuery } from '../useQuery';
import { SqlPeek } from './SqlPeek';

interface CityDay {
  uf: string;
  city: string;
  region: string;
  us_aqi_max: number | null;
  pm2_5_mean: number | null;
  temp_max_c: number | null;
  temp_min_c: number | null;
}

const SQL = `SELECT uf, city, region, us_aqi_max, pm2_5_mean, temp_max_c, temp_min_c
FROM daily
WHERE date = (SELECT max(date) FROM daily)
ORDER BY uf`;

export function AqiMap({ lake, selected, onSelect }: { lake: Lake | undefined; selected: string; onSelect: (uf: string) => void }) {
  const [metric, setMetric] = useState<Metric>('aqi');
  const [view, setView] = useState<'map' | 'table'>('map');
  const { result, error } = useQuery<CityDay>(lake, SQL);
  const scale = SCALES[metric];
  const rows = result?.rows ?? [];

  return (
    <section className="panel panel-map" aria-labelledby="map-title">
      <header className="panel-head">
        <h2 id="map-title">The 27 capitals</h2>
        <div className="segmented" role="group" aria-label="Metric">
          {(Object.keys(SCALES) as Metric[]).map((m) => (
            <button key={m} type="button" aria-pressed={m === metric} onClick={() => setMetric(m)}>
              {m === 'aqi' ? 'AQI' : m === 'pm25' ? 'PM2.5' : 'Temp'}
            </button>
          ))}
        </div>
      </header>
      <p className="panel-note">
        {scale.title}. {scale.note} Select a capital to load its history.
      </p>

      {view === 'map' ? (
        <div className="tiles" role="list" aria-label={`${scale.title} by capital`}>
          {rows.map((r) => {
            const pos = TILE_POSITIONS[r.uf] ?? [0, 0];
            const value = r[scale.column];
            const bin = binFor(scale, value);
            return (
              <button
                key={r.uf}
                role="listitem"
                type="button"
                className={`tile${r.uf === selected ? ' is-selected' : ''}`}
                style={{ gridColumn: pos[0] + 1, gridRow: pos[1] + 1, background: bin?.color ?? '#e6e2d8', color: bin?.ink ?? '#17212b' }}
                onClick={() => onSelect(r.uf)}
                title={`${r.city} (${r.uf}): ${fmt(value)} ${scale.unit} · ${bin?.label ?? 'no data'}`}
                aria-label={`${r.city}, ${scale.title} ${fmt(value)} ${scale.unit}, ${bin?.label ?? 'no data'}`}
              >
                <span className="tile-uf">{r.uf}</span>
                <span className="tile-value">{fmt(value, metric === 'aqi' ? 0 : 1)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Capital</th><th className="num">US AQI</th><th className="num">PM2.5</th><th className="num">Max °C</th><th className="num">Min °C</th></tr>
            </thead>
            <tbody>
              {[...rows].sort((a, b) => (b[scale.column] ?? -1) - (a[scale.column] ?? -1)).map((r) => (
                <tr key={r.uf} className={r.uf === selected ? 'is-selected' : undefined} onClick={() => onSelect(r.uf)}>
                  <td>{r.city} <span className="muted">{r.uf}</span></td>
                  <td className="num">{fmt(r.us_aqi_max, 0)}</td>
                  <td className="num">{fmt(r.pm2_5_mean)}</td>
                  <td className="num">{fmt(r.temp_max_c)}</td>
                  <td className="num">{fmt(r.temp_min_c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="legend-row">
        <ul className="legend" aria-label="Color scale">
          {scale.bins.map((b) => (
            <li key={b.label}>
              <span className="swatch" style={{ background: b.color }} />
              {b.label}
            </li>
          ))}
        </ul>
        <button type="button" className="link-button" onClick={() => setView(view === 'map' ? 'table' : 'map')}>
          {view === 'map' ? 'Show as table' : 'Show as map'}
        </button>
      </div>
      <SqlPeek result={result} error={error} />
    </section>
  );
}

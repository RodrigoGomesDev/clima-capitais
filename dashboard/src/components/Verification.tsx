import { useState } from 'react';
import type { Lake } from '../db';
import { MIN_HOURS_FOR_EXTREMES, VERIFICATION_SQL } from '../queries';
import { fmt } from '../scales';
import { useQuery } from '../useQuery';
import { SqlPeek } from './SqlPeek';

interface VerificationRow {
  uf: string;
  city: string;
  station: string;
  distance_km: number;
  days: number;
  hours: number;
  bias_c: number;
  mae_c: number;
  rmse_c: number;
  max_bias_c: number | null;
  wind_bias_kmh: number | null;
}

const SHOWN = 8;
const signed = (v: number | null) => (v === null ? '–' : `${v > 0.05 ? '+' : ''}${fmt(Math.abs(v) < 0.05 ? 0 : v)}`);

export function Verification({ lake, onSelect }: { lake: Lake | undefined; onSelect: (uf: string) => void }) {
  const [all, setAll] = useState(false);
  const { result, error } = useQuery<VerificationRow>(lake, lake?.hasVerification ? VERIFICATION_SQL : undefined);
  const rows = result?.rows ?? [];
  const hours = rows.reduce((n, r) => n + r.hours, 0);
  const weighted = (key: 'mae_c' | 'bias_c') => (hours ? rows.reduce((n, r) => n + r[key] * r.hours, 0) / hours : null);
  const under = rows.filter((r) => r.max_bias_c !== null && r.max_bias_c < 0).length;
  const scored = rows.filter((r) => r.max_bias_c !== null).length;

  return (
    <section className="panel panel-wide" aria-labelledby="verif-title">
      <header className="panel-head">
        <h2 id="verif-title">Model vs. weather stations</h2>
      </header>
      <p className="panel-note">
        Hourly 2 m temperature and 10 m wind of the lake against routine METAR reports from one airport per capital (Iowa
        Environmental Mesonet). Error is model minus station. Daily maximum needs {MIN_HOURS_FOR_EXTREMES}+ observed hours. The
        station is not at the model's point; the distance is listed. Air quality and rain are not verified.
      </p>
      {lake && !lake.hasVerification ? (
        <p className="empty">No station comparison in this lake yet.</p>
      ) : (
        <>
          {rows.length > 0 && (
            <dl className="stats">
              <div><dt className="kicker">Mean absolute error</dt><dd>{fmt(weighted('mae_c'), 2)} °C</dd></div>
              <div><dt className="kicker">Bias</dt><dd>{fmt(weighted('bias_c'), 2)} °C</dd></div>
              <div><dt className="kicker">Daily max too low</dt><dd>{under} of {scored}</dd></div>
              <div><dt className="kicker">Station hours</dt><dd>{hours.toLocaleString('en')}</dd></div>
            </dl>
          )}
          <div className="table-wrap">
            <table className="data-table verification">
              <thead>
                <tr>
                  <th>Capital</th><th className="hide-sm">Station</th><th className="num hide-sm">km</th>
                  <th className="num">MAE °C</th><th className="num">Bias °C</th><th className="num hide-sm">RMSE °C</th>
                  <th className="num">Max bias °C</th><th className="num hide-sm">Wind bias km/h</th><th className="num hide-sm">Hours</th>
                </tr>
              </thead>
              <tbody>
                {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
                  <tr key={r.uf} onClick={() => onSelect(r.uf)}>
                    <td>{r.city}</td>
                    <td className="hide-sm muted">{r.station}</td>
                    <td className="num hide-sm">{fmt(r.distance_km)}</td>
                    <td className="num">{fmt(r.mae_c, 2)}</td>
                    <td className="num">{signed(r.bias_c)}</td>
                    <td className="num hide-sm">{fmt(r.rmse_c, 2)}</td>
                    <td className="num">{signed(r.max_bias_c)}</td>
                    <td className="num hide-sm">{signed(r.wind_bias_kmh)}</td>
                    <td className="num hide-sm">{r.hours.toLocaleString('en')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > SHOWN && (
            <button type="button" className="link-button" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? `Show the ${SHOWN} largest errors` : `Show all ${rows.length} capitals`}
            </button>
          )}
          <SqlPeek result={result} error={error} />
        </>
      )}
    </section>
  );
}

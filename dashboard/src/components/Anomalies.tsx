import type { Lake } from '../db';
import { ANOMALIES_SQL } from '../queries';
import { fmt, METRIC_LABELS, METRIC_UNITS, shortDate } from '../scales';
import { useQuery } from '../useQuery';
import { SqlPeek } from './SqlPeek';

interface AnomalyRow {
  date: string;
  uf: string;
  city: string;
  metric: string;
  value: number;
  baseline_mean: number;
  baseline_std: number;
  z_score: number;
  total: number;
}

export function Anomalies({ lake, onSelect }: { lake: Lake | undefined; onSelect: (uf: string) => void }) {
  const { result, error } = useQuery<AnomalyRow>(lake, ANOMALIES_SQL);
  const rows = result?.rows ?? [];
  const total = rows[0]?.total ?? 0;
  return (
    <section className="panel" aria-labelledby="anom-title">
      <header className="panel-head">
        <h2 id="anom-title">Anomalies, last 7 days</h2>
      </header>
      <p className="panel-note">
        Days at least two standard deviations away from the capital's own previous 30 days (needs 14+ baseline days).
        {total > rows.length ? ` The ${rows.length} largest |z| of ${total}.` : ''}
      </p>
      {result && rows.length === 0 ? (
        <p className="empty">No anomalies in the last 7 days.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table anomalies">
            <thead>
              <tr><th>Day</th><th>Capital</th><th>Metric</th><th className="num">Value</th><th className="num hide-sm">Baseline</th><th className="num">z</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.date}-${r.uf}-${r.metric}`} onClick={() => onSelect(r.uf)}>
                  <td className="nowrap">{shortDate(r.date)}</td>
                  <td>{r.city}</td>
                  <td>{METRIC_LABELS[r.metric] ?? r.metric}</td>
                  <td className="num nowrap">{fmt(r.value)} <small>{METRIC_UNITS[r.metric]}</small></td>
                  <td className="num nowrap hide-sm">{fmt(r.baseline_mean)} ± {fmt(r.baseline_std)}</td>
                  <td className="num">
                    <span className={`z ${r.z_score > 0 ? 'z-up' : 'z-down'}`}>{r.z_score > 0 ? '▲' : '▼'} {fmt(Math.abs(r.z_score))}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SqlPeek result={result} error={error} />
    </section>
  );
}

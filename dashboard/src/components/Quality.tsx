import { shortDate } from '../scales';
import type { QualityRun } from '../types';
import { DATA_URL } from '../db';

export function Quality({ runs }: { runs: QualityRun[] | undefined }) {
  const recent = (runs ?? []).slice(0, 21);
  const latest = recent[0];
  return (
    <section className="panel" aria-labelledby="quality-title">
      <header className="panel-head">
        <h2 id="quality-title">Data quality</h2>
      </header>
      <p className="panel-note">
        Every day is checked before it is loaded: contracts, completeness (24 h × 27 capitals), plausible ranges, duplicates and
        freshness. A failing check stops the run, so a bad day never reaches the lake.
      </p>
      {latest && (
        <p className="quality-latest">
          <span className={`badge badge-${latest.status}`}>{latest.status === 'passed' ? '✓ passed' : '✕ failed'}</span>
          <span>
            Latest day <strong>{shortDate(latest.date)}</strong>: {latest.passed}/{latest.total} checks passed
            {latest.warned ? `, ${latest.warned} warning${latest.warned > 1 ? 's' : ''}` : ''}, {latest.rows.toLocaleString('en')} rows.
          </span>
          <a href={new URL(`quality/${latest.date}.json`, DATA_URL).toString()}>Full report</a>
        </p>
      )}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Day</th><th>Run</th><th>Status</th><th className="num">Checks</th><th className="num">Rows</th></tr>
          </thead>
          <tbody>
            {recent.slice(0, 8).map((r) => (
              <tr key={r.date}>
                <td className="nowrap">{shortDate(r.date)}</td>
                <td className="muted">{r.mode}</td>
                <td>
                  <span className={`badge badge-${r.status}`}>{r.status}</span>
                  {r.not_passing.map((c) => <span key={c.id} className="muted small"> {c.id}</span>)}
                </td>
                <td className="num">{r.passed}/{r.total}</td>
                <td className="num">{r.rows.toLocaleString('en')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="quality-strip" aria-label="Status of the last 21 days">
        {[...recent].reverse().map((r) => (
          <span key={r.date} className={`cell cell-${r.status}${r.warned ? ' cell-warned' : ''}`} title={`${r.date}: ${r.status}, ${r.passed}/${r.total}`} />
        ))}
        <span className="muted small">last {recent.length} days</span>
      </div>
    </section>
  );
}

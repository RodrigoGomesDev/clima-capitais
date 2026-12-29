import { useState } from 'react';
import type { Lake } from '../db';
import type { QueryResult } from '../types';

const EXAMPLES: { label: string; sql: string }[] = [
  {
    label: 'Hottest hour per capital',
    sql: `-- When was each capital hottest on the latest day? (hourly data)
SELECT city, arg_max(time_local, temperature_c) AS hottest_at,
       max(temperature_c) AS temp_c
FROM hourly
WHERE date = (SELECT max(date) FROM hourly)
GROUP BY city
ORDER BY temp_c DESC
LIMIT 10;`,
  },
  {
    label: 'Days over WHO PM2.5',
    sql: `-- Share of city-days above the WHO 24h PM2.5 guideline, by region
SELECT region,
       count(*) FILTER (WHERE pm2_5_mean > 15) AS days_over,
       count(*) AS city_days,
       round(100.0 * days_over / city_days, 1) AS pct
FROM daily
GROUP BY region
ORDER BY pct DESC;`,
  },
  {
    label: 'Ozone by hour of day',
    sql: `-- Ozone builds up with sunlight: average by local hour, all capitals
SELECT hour, round(avg(o3), 1) AS o3_ugm3, round(avg(no2), 1) AS no2_ugm3
FROM hourly
GROUP BY hour
ORDER BY hour;`,
  },
  {
    label: 'Rain totals',
    sql: `SELECT city, round(sum(precipitation_mm), 1) AS rain_mm,
       count(*) FILTER (WHERE precipitation_mm >= 1) AS rainy_days
FROM daily
GROUP BY city
ORDER BY rain_mm DESC
LIMIT 10;`,
  },
  {
    label: 'Schema',
    sql: `DESCRIBE daily;`,
  },
];

const MAX_ROWS = 500;

function cell(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean' || typeof v === 'bigint') return v.toString();
  return JSON.stringify(v) ?? '';
}

export function SqlConsole({ lake, setupSql }: { lake: Lake | undefined; setupSql: string | undefined }) {
  const [sql, setSql] = useState(EXAMPLES[0]?.sql ?? '');
  const [result, setResult] = useState<QueryResult | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [running, setRunning] = useState(false);

  const run = async (text = sql) => {
    if (!lake) return;
    setRunning(true);
    setError(undefined);
    try {
      setResult(await lake.query(text));
    } catch (err) {
      setResult(undefined);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="panel panel-sql" aria-labelledby="sql-title">
      <header className="panel-head">
        <h2 id="sql-title">Run your own SQL</h2>
      </header>
      <p className="panel-note">
        DuckDB runs in this tab and reads the Parquet files over HTTP. Views: <code>daily</code>, <code>hourly</code>,{' '}
        <code>rolling_7d</code>, <code>anomalies</code>, <code>rankings</code>, <code>verification</code>.
      </p>
      <div className="chips" role="group" aria-label="Example queries">
        {EXAMPLES.map((e) => (
          <button
            key={e.label}
            type="button"
            className="chip"
            onClick={() => {
              setSql(e.sql);
              void run(e.sql);
            }}
          >
            {e.label}
          </button>
        ))}
      </div>
      <textarea
        className="sql-input"
        value={sql}
        spellCheck={false}
        aria-label="SQL query"
        rows={9}
        onChange={(e) => setSql(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void run();
          }
        }}
      />
      <div className="sql-actions">
        <button type="button" className="primary" disabled={!lake || running} onClick={() => void run()}>
          {running ? 'Running…' : lake ? 'Run query' : 'Loading DuckDB…'}
        </button>
        <span className="muted small">⌘/Ctrl + Enter</span>
        {result && (
          <span className="sql-meta">
            {result.rows.length} row{result.rows.length === 1 ? '' : 's'} · {result.ms.toFixed(0)} ms
          </span>
        )}
      </div>
      {error && <pre className="sql-error" role="alert">{error}</pre>}
      {result && (
        <div className="table-wrap result">
          <table className="data-table mono">
            <thead>
              <tr>{result.columns.map((c) => <th key={c}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {result.rows.slice(0, MAX_ROWS).map((r, i) => (
                <tr key={i}>{result.columns.map((c) => <td key={c}>{cell(r[c])}</td>)}</tr>
              ))}
            </tbody>
          </table>
          {result.rows.length > MAX_ROWS && <p className="muted small">Showing the first {MAX_ROWS} rows.</p>}
        </div>
      )}
      {setupSql && (
        <details className="sql-peek">
          <summary><span className="sql-tag">SETUP</span><span className="sql-meta">how the views are created</span></summary>
          <pre><code>{setupSql}</code></pre>
        </details>
      )}
    </section>
  );
}

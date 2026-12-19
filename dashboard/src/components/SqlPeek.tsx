import type { QueryResult } from '../types';

/** The query behind a panel, with its timing. Every number on the page comes from one of these. */
export function SqlPeek({ result, error, label = 'SQL' }: { result: QueryResult<unknown> | undefined; error?: string | undefined; label?: string }) {
  if (error) return <p className="sql-error" role="alert">Query failed: {error}</p>;
  if (!result) return <p className="sql-meta">running query…</p>;
  return (
    <details className="sql-peek">
      <summary>
        <span className="sql-tag">{label}</span>
        <span className="sql-meta">
          {result.rows.length} row{result.rows.length === 1 ? '' : 's'} · {result.ms.toFixed(0)} ms in DuckDB-WASM
        </span>
      </summary>
      <pre><code>{result.sql.trim()}</code></pre>
    </details>
  );
}

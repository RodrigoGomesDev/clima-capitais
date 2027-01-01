import * as duckdb from '@duckdb/duckdb-wasm';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import { OPEN_CONFIG, prefetchFor, type Dataset } from './engine';
import type { Manifest, QueryResult, Row } from './types';

/** Where the lake is served from: `<base>/data/`, next to the app. */
export const DATA_URL = new URL(`${import.meta.env.BASE_URL}data/`, window.location.origin).toString();

export interface Lake {
  query<T = Row>(sql: string): Promise<QueryResult<T>>;
  /** The SQL that created the views, shown in the UI. */
  setupSql: string;
  version: string;
  /** Whether the lake holds the station comparison. */
  hasVerification: boolean;
}

const VERIFICATION = 'marts/verification.parquet';

/** Arrow values → plain JSON-ish values (BigInt counts become numbers, dates ISO strings). */
function plain(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  return value;
}

const fileList = (paths: string[]) => `[\n    ${paths.map((p) => `'${p}'`).join(',\n    ')}\n  ]`;

/**
 * Boot DuckDB-WASM in a worker and expose the lake as SQL views. Each Parquet file is registered
 * under its lake path (e.g. `daily/date=2026-12-17/part.parquet`), so Hive partitioning works as
 * it does on disk, and DuckDB fetches only the byte ranges a query needs.
 */
export async function openLake(manifest: Manifest): Promise<Lake> {
  const worker = new Worker(ehWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(ehWasm);
  await db.open(OPEN_CONFIG);
  const conn = await db.connect();

  const files = [
    ...manifest.datasets.daily.map((p) => p.path),
    ...manifest.datasets.hourly.map((p) => p.path),
    ...manifest.marts.filter((m) => m.endsWith('.parquet')),
  ];
  await Promise.all(files.map((f) => db.registerFileURL(f, new URL(f, DATA_URL).toString(), duckdb.DuckDBDataProtocol.HTTP, false)));

  // Written by `npm run observe`, apart from the manifest: a lake may not have it yet.
  const hasVerification = (await fetch(new URL(VERIFICATION, DATA_URL), { method: 'HEAD' })).ok;
  if (hasVerification) await db.registerFileURL(VERIFICATION, new URL(VERIFICATION, DATA_URL).toString(), duckdb.DuckDBDataProtocol.HTTP, false);

  const hive = `hive_partitioning = true, hive_types = {'date': DATE}`;
  const setupSql = [
    `CREATE VIEW daily AS\nSELECT * FROM read_parquet(${fileList(manifest.datasets.daily.map((p) => p.path))}, ${hive});`,
    `CREATE VIEW hourly AS\nSELECT * FROM read_parquet(${fileList(manifest.datasets.hourly.map((p) => p.path))}, ${hive});`,
    `CREATE VIEW rolling_7d AS SELECT * FROM 'marts/rolling_7d.parquet';`,
    `CREATE VIEW anomalies AS SELECT * FROM 'marts/anomalies.parquet';`,
    `CREATE VIEW rankings AS SELECT * FROM 'marts/rankings.parquet';`,
    ...(hasVerification ? [`CREATE VIEW verification AS SELECT * FROM '${VERIFICATION}';`] : []),
  ].join('\n\n');
  for (const statement of setupSql.split(';').map((s) => s.trim()).filter(Boolean)) await conn.query(statement);

  const versionTable = await conn.query('SELECT version() AS v');
  const version = String(versionTable.getChildAt(0)?.get(0) ?? '');

  /*
   * DuckDB-WASM reads registered URLs one file at a time, so the first query over `daily` or
   * `hourly` (one file per day) would pay one round trip per partition in sequence. Instead, the
   * first time a query mentions either, download all its partitions in parallel and hand DuckDB
   * the bytes under the same names. The views and the SQL stay exactly the same.
   */
  const ready: Partial<Record<Dataset, Promise<void>>> = {};
  const warm = (dataset: Dataset) =>
    (ready[dataset] ??= Promise.all(
      manifest.datasets[dataset].map(async (p) => {
        const res = await fetch(new URL(p.path, DATA_URL));
        if (!res.ok) throw new Error(`GET ${p.path}: HTTP ${res.status}`);
        await db.registerFileBuffer(p.path, new Uint8Array(await res.arrayBuffer()));
      }),
    ).then(
      () => undefined,
      (err: unknown) => {
        delete ready[dataset]; // let the next query retry
        throw err;
      },
    ));

  // Queries run one at a time on a single connection; chain them so callers never interleave.
  let queue: Promise<unknown> = Promise.resolve();
  const query = <T = Row>(sql: string): Promise<QueryResult<T>> => {
    const run = queue.then(async () => {
      const t0 = performance.now();
      await Promise.all(prefetchFor(sql).map(warm));
      const table = await conn.query(sql);
      const ms = performance.now() - t0;
      const columns = table.schema.fields.map((f) => f.name);
      // Arrow hands TIMESTAMP and DATE over as epoch milliseconds; show them as readable text.
      const temporal = new Map<string, number>();
      for (const f of table.schema.fields) {
        const type = String(f.type);
        if (type.startsWith('Timestamp')) temporal.set(f.name, 16);
        else if (type.startsWith('Date')) temporal.set(f.name, 10);
      }
      const rows = table.toArray().map((r: { toJSON(): Row }) => {
        const obj = r.toJSON();
        for (const k of Object.keys(obj)) {
          const v: unknown = obj[k];
          const len = temporal.get(k);
          obj[k] = len && (typeof v === 'number' || typeof v === 'bigint') ? new Date(Number(v)).toISOString().slice(0, len).replace('T', ' ') : plain(v);
        }
        return obj as T;
      });
      return { sql, rows, columns, ms };
    });
    queue = run.catch(() => undefined);
    return run;
  };

  return { query, setupSql, version, hasVerification };
}

export async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(new URL(path, DATA_URL));
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

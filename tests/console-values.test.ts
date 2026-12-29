import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPEN_CONFIG } from '../dashboard/src/engine.js';

/** The same engine the dashboard runs, in its blocking Node build, with the dashboard's settings. */
const require = createRequire(import.meta.url);
const dist = dirname(require.resolve('@duckdb/duckdb-wasm'));

interface Connection {
  query(sql: string): { toArray(): { toJSON(): Record<string, unknown> }[] };
  close(): void;
}

/** The part of the blocking build this test drives (its own types need the DOM). */
interface Blocking {
  NODE_RUNTIME: unknown;
  VoidLogger: new () => unknown;
  createDuckDB(bundles: unknown, logger: unknown, runtime: unknown): Promise<{
    instantiate(): Promise<unknown>;
    open(config: unknown): void;
    connect(): Connection;
  }>;
}

describe('values the SQL console receives', () => {
  let conn: Connection;

  beforeAll(async () => {
    const duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs') as Blocking;
    const db = await duckdb.createDuckDB(
      { mvp: { mainModule: join(dist, 'duckdb-mvp.wasm') }, eh: { mainModule: join(dist, 'duckdb-eh.wasm') } },
      new duckdb.VoidLogger(),
      duckdb.NODE_RUNTIME,
    );
    await db.instantiate();
    db.open(OPEN_CONFIG);
    conn = db.connect();
  });
  afterAll(() => conn.close());

  const row = (sql: string) => conn.query(sql).toArray()[0]!.toJSON();

  it('reads decimal literals and casts with their scale', () => {
    expect(row('SELECT 1.5 AS a, 0.1::DECIMAL(4,2) AS b')).toEqual({ a: 1.5, b: 0.1 });
  });

  it('reads integer sums, which DuckDB types as HUGEINT, as numbers', () => {
    expect(row('SELECT sum(h) AS s FROM range(100) t(h)')).toEqual({ s: 4950 });
  });
});

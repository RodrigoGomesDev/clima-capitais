import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { beforeAll, describe, expect, it } from 'vitest';
import { ANOMALIES_SQL, ANOMALY_LIMIT } from '../dashboard/src/queries.js';

describe('anomalies panel query', () => {
  let conn: DuckDBConnection;

  beforeAll(async () => {
    conn = await (await DuckDBInstance.create(':memory:')).connect();
    // 20 mild flags on the latest day, one extreme flag five days earlier.
    await conn.run(`CREATE TABLE anomalies AS
      SELECT DATE '2026-12-10' AS date, 'U' || i AS uf, 'City' AS city, 'temp_max_c' AS metric, 30.0 AS value,
             25.0 AS baseline_mean, 2.0 AS baseline_std, 2.1 AS z_score, true AS is_anomaly
      FROM range(20) t(i)
      UNION ALL SELECT DATE '2026-12-05', 'SP', 'São Paulo', 'pm2_5_mean', 90, 10, 5, -16.0, true`);
  });

  const rows = async () => (await conn.runAndReadAll(ANOMALIES_SQL)).getRowObjectsJson();

  it('keeps the strongest anomaly of the week, not only the latest day', async () => {
    const got = await rows();
    expect(got).toHaveLength(ANOMALY_LIMIT);
    expect(got[0]).toMatchObject({ uf: 'SP', date: '2026-12-05' });
  });

  it('reports how many anomalies the week has, so a cut list says so', async () => {
    expect(Number((await rows())[0]?.total)).toBe(21);
  });
});

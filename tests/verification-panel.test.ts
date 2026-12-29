import { DuckDBInstance } from '@duckdb/node-api';
import { describe, expect, it } from 'vitest';
import { VERIFICATION_SQL } from '../dashboard/src/queries.js';

describe('verification panel query', () => {
  it('weights errors by hours and leaves thin days out of the daily extremes', async () => {
    const conn = await (await DuckDBInstance.create(':memory:')).connect();
    // A full day with 1 degree of error and a 3-hour day with 9 degrees.
    await conn.run(`CREATE TABLE verification AS SELECT * FROM (VALUES
      ('SP', 'São Paulo', 'SBSP', 8.8, 24, -1.0, 1.0, 1.0, 30.0, 29.0, 2.0, 24),
      ('SP', 'São Paulo', 'SBSP', 8.8, 3, -9.0, 9.0, 81.0, 30.0, 21.0, 2.0, 3)
    ) t(uf, city, station, distance_km, temp_hours, temp_bias_c, temp_mae_c, temp_mse, observed_temp_max_c, model_temp_max_c, wind_bias_kmh, wind_hours)`);
    const [row] = (await conn.runAndReadAll(VERIFICATION_SQL)).getRowObjectsJson();
    expect(Number(row?.hours)).toBe(27);
    expect(row?.mae_c).toBeCloseTo((24 + 27) / 27, 6);
    expect(row?.max_bias_c).toBeCloseTo(-1, 6);
  });
});

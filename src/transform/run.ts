import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARQUET_OPTIONS, sqlString, type Lake } from '../load/lake.js';
import { promote, writeJsonIfChanged, type WriteStatus } from '../load/files.js';

export const SQL_DIR = fileURLToPath(new URL('../../sql/', import.meta.url));

/** Tables built by the SQL models and exported as Parquet for the dashboard. */
export const MART_TABLES = ['rolling_7d', 'anomalies', 'rankings'] as const;

export interface TransformResult {
  models: string[];
  outputs: Record<string, WriteStatus>;
  latestDate: string | null;
}

/** Run every `sql/NN_*.sql` model in order against the lake. */
export async function runModels(lake: Lake, sqlDir = SQL_DIR): Promise<string[]> {
  const files = (await readdir(sqlDir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  for (const file of files) {
    const sql = (await readFile(join(sqlDir, file), 'utf8')).replaceAll('{{lake}}', lake.root.replaceAll("'", "''"));
    await lake.connection.run(sql);
  }
  return files;
}

async function exportParquet(lake: Lake, table: string, target: string): Promise<WriteStatus> {
  const tmp = `${target}.tmp`;
  await lake.connection.run(`COPY (SELECT * FROM ${table}) TO ${sqlString(tmp)} (${PARQUET_OPTIONS})`);
  return (await promote(tmp, target)).status;
}

/**
 * Build the marts: Parquet tables for ad-hoc SQL in the browser, and one small JSON with the
 * headline numbers for the latest day so the dashboard has something to show before DuckDB-WASM
 * has finished loading.
 */
export async function transform(lake: Lake): Promise<TransformResult> {
  if (!existsSync(join(lake.root, 'daily'))) return { models: [], outputs: {}, latestDate: null };
  const models = await runModels(lake);
  const marts = join(lake.root, 'marts');
  const outputs: Record<string, WriteStatus> = {};
  await mkdir(marts, { recursive: true });

  for (const table of MART_TABLES) {
    outputs[`marts/${table}.parquet`] = await exportParquet(lake, table, join(marts, `${table}.parquet`));
  }

  const [latest] = await lake.query<{ date: string | null }>(`SELECT max(date)::VARCHAR AS date FROM daily`);
  const latestDate = latest?.date ?? null;
  if (latestDate) {
    const d = sqlString(latestDate);
    const rankings = await lake.query<{ ranking: string; rank: number; uf: string; city: string; value: number | null }>(
      `SELECT ranking, rank::INT AS rank, uf, city, value FROM rankings WHERE date = ${d} AND rank <= 5 ORDER BY ranking, rank`,
    );
    const anomalies = await lake.query(
      `SELECT uf, city, metric, value, baseline_mean, baseline_std, baseline_days::INT AS baseline_days, z_score
       FROM anomalies WHERE date = ${d} AND is_anomaly ORDER BY abs(z_score) DESC, uf, metric`,
    );
    const [national] = await lake.query(
      `SELECT count(*)::INT AS capitals,
              round(avg(pm2_5_mean), 1) AS pm2_5_mean,
              max(us_aqi_max) AS us_aqi_max,
              max(temp_max_c) AS temp_max_c,
              min(temp_min_c) AS temp_min_c,
              round(sum(precipitation_mm), 1) AS precipitation_total_mm
       FROM daily WHERE date = ${d}`,
    );
    const [span] = await lake.query<{ first: string; days: number }>(
      `SELECT min(date)::VARCHAR AS first, count(DISTINCT date)::INT AS days FROM daily`,
    );
    const grouped: Record<string, unknown[]> = {};
    for (const r of rankings) (grouped[r.ranking] ??= []).push({ rank: r.rank, uf: r.uf, city: r.city, value: r.value });

    outputs['marts/latest.json'] = await writeJsonIfChanged(join(marts, 'latest.json'), {
      date: latestDate,
      history: span,
      national,
      rankings: grouped,
      anomalies,
    });
  }

  return { models, outputs, latestDate };
}

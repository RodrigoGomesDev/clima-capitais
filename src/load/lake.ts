import { DuckDBInstance, type DuckDBAppender, type DuckDBConnection } from '@duckdb/node-api';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DAILY_COLUMNS, HOURLY_COLUMNS, OBSERVED_COLUMNS, type DailyRow, type HourlyRow, type ObservedRow } from '../contracts.js';
import { promote, type WriteStatus } from './files.js';

export type Dataset = 'hourly' | 'daily' | 'observed';

export interface PartitionWrite {
  dataset: Dataset;
  date: string;
  path: string;
  rows: number;
  bytes: number;
  sha256: string;
  status: WriteStatus;
}

type ColumnSpec = readonly (readonly [string, string])[];

const SPECS = {
  hourly: { columns: HOURLY_COLUMNS, order: 'uf, time_local' },
  daily: { columns: DAILY_COLUMNS, order: 'uf' },
  observed: { columns: OBSERVED_COLUMNS, order: 'uf, time_local' },
} as const satisfies Record<Dataset, { columns: ColumnSpec; order: string }>;

/** Parquet writer settings. Fixed so the same rows always produce the same bytes. */
export const PARQUET_OPTIONS = "FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 122880";

export const sqlString = (s: string) => `'${s.replaceAll("'", "''")}'`;

export function partitionPath(root: string, dataset: Dataset, date: string): string {
  return join(root, dataset, `date=${date}`, 'part.parquet');
}

function append(appender: DuckDBAppender, type: string, value: unknown): void {
  if (value === null || value === undefined) return appender.appendNull();
  switch (type) {
    case 'VARCHAR':
    case 'TIMESTAMP': // staged as text, cast in the COPY query
      return appender.appendVarchar(value as string);
    case 'TINYINT':
      return appender.appendTinyInt(Number(value));
    case 'SMALLINT':
      return appender.appendSmallInt(Number(value));
    case 'INTEGER':
      return appender.appendInteger(Number(value));
    case 'DOUBLE':
      return appender.appendDouble(Number(value));
    default:
      throw new Error(`Unsupported column type ${type}`);
  }
}

/**
 * The lake: Hive-partitioned Parquet under `root` (`hourly/date=YYYY-MM-DD/part.parquet`).
 * One file per day and dataset; a write replaces the whole partition, so loading a day twice
 * can never duplicate rows, and identical input produces byte-identical files.
 */
export class Lake {
  private constructor(
    readonly root: string,
    private readonly instance: DuckDBInstance,
    readonly connection: DuckDBConnection,
  ) {}

  static async open(root: string): Promise<Lake> {
    // A single thread keeps Parquet row order and layout fully deterministic; the data is small.
    const instance = await DuckDBInstance.create(':memory:', { threads: '1' });
    const connection = await instance.connect();
    return new Lake(root, instance, connection);
  }

  close(): void {
    this.connection.closeSync();
    this.instance.closeSync();
  }

  async writePartition(dataset: 'hourly', date: string, rows: readonly HourlyRow[]): Promise<PartitionWrite>;
  async writePartition(dataset: 'daily', date: string, rows: readonly DailyRow[]): Promise<PartitionWrite>;
  async writePartition(dataset: 'observed', date: string, rows: readonly ObservedRow[]): Promise<PartitionWrite>;
  async writePartition(dataset: Dataset, date: string, rows: readonly (HourlyRow | DailyRow | ObservedRow)[]): Promise<PartitionWrite> {
    if (rows.length === 0) throw new Error(`Refusing to write an empty ${dataset} partition for ${date}`);
    const wrong = rows.find((r) => r.date !== date);
    if (wrong) throw new Error(`Row for ${wrong.date} cannot go into partition date=${date}`);

    const { columns, order } = SPECS[dataset];
    const stage = `stage_${dataset}`;
    const ddl = columns.map(([name, type]) => `${name} ${type === 'TIMESTAMP' ? 'VARCHAR' : type}`).join(', ');
    await this.connection.run(`CREATE OR REPLACE TABLE ${stage} (${ddl})`);

    const appender = await this.connection.createAppender(stage);
    for (const row of rows) {
      const record = row as unknown as Record<string, unknown>;
      for (const [name, type] of columns) append(appender, type, record[name]);
      appender.endRow();
    }
    appender.closeSync();

    // The partition key lives in the path, Hive style, so it is not repeated inside the file.
    const select = columns.map(([name, type]) => (type === 'TIMESTAMP' ? `CAST(${name} AS TIMESTAMP) AS ${name}` : name)).join(', ');
    const target = partitionPath(this.root, dataset, date);
    const tmp = `${target}.tmp`;
    await mkdir(dirname(target), { recursive: true });
    await this.connection.run(`COPY (SELECT ${select} FROM ${stage} ORDER BY ${order}) TO ${sqlString(tmp)} (${PARQUET_OPTIONS})`);
    await this.connection.run(`DROP TABLE ${stage}`);

    const { status, sha256 } = await promote(tmp, target);
    const { size } = await stat(target);
    return { dataset, date, path: target, rows: rows.length, bytes: size, sha256, status };
  }

  /** Read a dataset back (all partitions), for tests and checks. */
  async query<T = Record<string, unknown>>(sql: string): Promise<T[]> {
    const reader = await this.connection.runAndReadAll(sql);
    return reader.getRowObjectsJson() as T[];
  }

  /** Run a query that must return exactly one row. */
  async one<T = Record<string, unknown>>(sql: string): Promise<T> {
    const rows = await this.query<T>(sql);
    if (rows.length !== 1) throw new Error(`Expected one row, got ${rows.length}: ${sql}`);
    return rows[0] as T;
  }

  glob(dataset: Dataset): string {
    return `read_parquet(${sqlString(join(this.root, dataset, '*', 'part.parquet'))}, hive_partitioning = true, hive_types = {'date': DATE}, union_by_name = true)`;
  }
}

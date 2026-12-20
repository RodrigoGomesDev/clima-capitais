export interface PartitionEntry {
  date: string;
  path: string;
  rows: number;
  bytes: number;
  sha256: string;
}

export interface CityInfo {
  uf: string;
  name: string;
  ibge_code: number;
  region: string;
  timezone: string;
}

export interface Manifest {
  schema_version: number;
  latest_date: string | null;
  cities: CityInfo[];
  datasets: { hourly: PartitionEntry[]; daily: PartitionEntry[] };
  marts: string[];
}

export interface RankingEntry {
  rank: number;
  uf: string;
  city: string;
  value: number | null;
}

export interface Latest {
  date: string;
  history: { first: string; days: number };
  national: {
    capitals: number;
    pm2_5_mean: number;
    us_aqi_max: number;
    temp_max_c: number;
    temp_min_c: number;
    precipitation_total_mm: number;
  };
  rankings: Record<string, RankingEntry[]>;
  anomalies: { uf: string; city: string; metric: string; value: number; baseline_mean: number; z_score: number }[];
}

export interface QualityRun {
  date: string;
  mode: 'daily' | 'backfill';
  status: 'passed' | 'failed';
  rows: number;
  total: number;
  passed: number;
  warned: number;
  failed: number;
  not_passing: { id: string; status: string; observed: string }[];
}

export type Row = Record<string, unknown>;

export interface QueryResult<T = Row> {
  sql: string;
  rows: T[];
  columns: string[];
  ms: number;
}

/** `marts/badge.json`: the shields.io endpoint JSON behind the README "data" badge. */
export interface Badge {
  schemaVersion: 1;
  label: string;
  message: string;
  color: 'brightgreen' | 'yellow' | 'red' | 'lightgrey';
}

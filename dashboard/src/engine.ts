/** DuckDB-WASM settings and prefetch rules. No imports on purpose: the pipeline tests use this file. */

// Every file in the lake is small (tens of KB), so one plain GET per file is much faster than
// DuckDB's default HEAD + several range requests, especially for queries that touch all days.
export const OPEN_CONFIG = {
  filesystem: { reliableHeadRequests: true, forceFullHTTPReads: true },
  // Arrow hands DECIMAL (and HUGEINT, the type of an integer sum) to JavaScript as raw 128-bit
  // words with no scale: 1.5 would read as 15.
  query: { castDecimalToDouble: true },
};

export type Dataset = 'daily' | 'hourly';

/** Partitioned views whose files are downloaded in parallel before `sql` runs. */
export function prefetchFor(sql: string): Dataset[] {
  return (['daily', 'hourly'] as const).filter((d) => new RegExp(`\\b${d}\\b`, 'i').test(sql));
}

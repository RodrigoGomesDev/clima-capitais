import { useEffect, useState } from 'react';
import type { Lake } from './db';
import type { QueryResult, Row } from './types';

export interface QueryState<T> {
  result: QueryResult<T> | undefined;
  error: string | undefined;
  loading: boolean;
}

interface Settled<T> {
  sql: string;
  result?: QueryResult<T>;
  error?: string;
}

/**
 * Run `sql` whenever it changes. The previous result stays on screen (marked as loading) while
 * the next one runs, so panels never flash empty.
 */
export function useQuery<T = Row>(lake: Lake | undefined, sql: string | undefined): QueryState<T> {
  const [settled, setSettled] = useState<Settled<T>>();

  useEffect(() => {
    if (!lake || !sql) return;
    let cancelled = false;
    lake.query<T>(sql).then(
      (result) => {
        if (!cancelled) setSettled({ sql, result });
      },
      (err: unknown) => {
        if (!cancelled) setSettled({ sql, error: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [lake, sql]);

  return { result: settled?.result, error: settled?.error, loading: settled?.sql !== sql };
}

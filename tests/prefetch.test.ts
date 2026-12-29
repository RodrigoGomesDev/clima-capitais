import { describe, expect, it } from 'vitest';
import { prefetchFor } from '../dashboard/src/engine.js';

describe('prefetchFor', () => {
  it('downloads the daily partitions in parallel for queries over daily', () => {
    expect(prefetchFor('SELECT * FROM daily')).toEqual(['daily']);
    expect(prefetchFor('SELECT * FROM daily JOIN rolling_7d USING (date, uf)')).toEqual(['daily']);
  });

  it('downloads only what a query names', () => {
    expect(prefetchFor('SELECT * FROM hourly')).toEqual(['hourly']);
    expect(prefetchFor('SELECT * FROM rankings')).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { addDays, dateRange, daysBetween, isIsoDate, localDate, previousDay } from '../src/dates.js';

describe('dates', () => {
  it('validates ISO dates strictly', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-2-1')).toBe(false);
  });

  it('computes the previous local day in São Paulo, not UTC', () => {
    // 01:30 UTC on Dec 19 is still 22:30 on Dec 18 in São Paulo (UTC-3)
    const now = new Date('2026-12-19T01:30:00Z');
    expect(localDate(now, 'America/Sao_Paulo')).toBe('2026-12-18');
    expect(previousDay(now, 'America/Sao_Paulo')).toBe('2026-12-17');
    expect(previousDay(now, 'UTC')).toBe('2026-12-18');
  });

  it('builds inclusive ranges across month and year boundaries', () => {
    expect(dateRange('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-11-04', '2026-12-18')).toBe(44);
    expect(() => dateRange('2026-12-02', '2026-12-01')).toThrow(/after/);
  });
});

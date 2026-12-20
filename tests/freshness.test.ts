import { describe, expect, it } from 'vitest';
import { expectedLatest, freshness } from '../dashboard/src/freshness.js';

describe('expectedLatest', () => {
  it('is yesterday in São Paulo once the morning run has had time to finish', () => {
    expect(expectedLatest(new Date('2026-12-20T12:00:00Z'))).toBe('2026-12-19');
    expect(expectedLatest(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-19');
  });

  it('still accepts the day before yesterday while the run may be pending', () => {
    expect(expectedLatest(new Date('2026-12-20T09:20:00Z'))).toBe('2026-12-18');
    expect(expectedLatest(new Date('2026-12-20T11:59:59Z'))).toBe('2026-12-18');
  });

  it('uses the São Paulo calendar day, not the UTC one, just after midnight UTC', () => {
    // 01:00 UTC on the 21st is still 22:00 on the 20th in São Paulo.
    expect(expectedLatest(new Date('2026-12-21T01:00:00Z'))).toBe('2026-12-18');
  });

  it('crosses month and year boundaries', () => {
    expect(expectedLatest(new Date('2027-01-01T15:00:00Z'))).toBe('2026-12-31');
    expect(expectedLatest(new Date('2027-03-01T15:00:00Z'))).toBe('2027-02-28');
  });
});

describe('freshness', () => {
  it('is current when the lake holds the expected day', () => {
    expect(freshness('2026-12-19', new Date('2026-12-20T14:00:00Z'))).toEqual({
      latest: '2026-12-19',
      expected: '2026-12-19',
      daysBehind: 0,
    });
  });

  it('counts the days the lake is behind when runs are missing', () => {
    expect(freshness('2026-12-16', new Date('2026-12-20T14:00:00Z')).daysBehind).toBe(3);
  });

  it('never reports a negative delay (a manual run can load yesterday before noon UTC)', () => {
    expect(freshness('2026-12-19', new Date('2026-12-20T10:00:00Z')).daysBehind).toBe(0);
  });
});

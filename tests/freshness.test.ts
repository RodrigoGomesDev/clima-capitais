import { describe, expect, it } from 'vitest';
import { expectedLatest, freshness } from '../dashboard/src/freshness.js';

describe('expectedLatest', () => {
  it('is the previous day once even a late scheduled run has had time to commit', () => {
    expect(expectedLatest(new Date('2026-12-20T22:00:00Z'))).toBe('2026-12-19');
    expect(expectedLatest(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-19');
  });

  it('does not expect the new day while the scheduled run is still queued', () => {
    // GitHub started these runs hours after the 09:17 UTC schedule: snapshots landed 15:15 to 20:02 UTC.
    expect(expectedLatest(new Date('2026-12-20T12:00:00Z'))).toBe('2026-12-18');
    expect(expectedLatest(new Date('2026-12-20T20:05:00Z'))).toBe('2026-12-18');
  });

  it('keeps expecting the last committed day across midnight UTC', () => {
    expect(expectedLatest(new Date('2026-12-21T01:00:00Z'))).toBe('2026-12-19');
  });

  it('crosses month and year boundaries', () => {
    expect(expectedLatest(new Date('2027-01-01T23:00:00Z'))).toBe('2026-12-31');
    expect(expectedLatest(new Date('2027-03-01T23:00:00Z'))).toBe('2027-02-28');
  });
});

describe('freshness', () => {
  it('is current when the lake holds the expected day', () => {
    expect(freshness('2026-12-19', new Date('2026-12-20T23:00:00Z'))).toEqual({
      latest: '2026-12-19',
      expected: '2026-12-19',
      daysBehind: 0,
    });
  });

  it('counts the days the lake is behind when runs are missing', () => {
    expect(freshness('2026-12-16', new Date('2026-12-20T23:00:00Z')).daysBehind).toBe(3);
  });

  it('never reports a negative delay (a manual run can load yesterday before noon UTC)', () => {
    expect(freshness('2026-12-19', new Date('2026-12-20T10:00:00Z')).daysBehind).toBe(0);
  });
});

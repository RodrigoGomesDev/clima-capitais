import { describe, expect, it } from 'vitest';
import { buildBadge } from '../src/validate/badge.js';
import type { QualityReport } from '../src/validate/checks.js';

function report(date: string, summary: Partial<QualityReport['summary']> = {}): QualityReport {
  const s = { total: 18, passed: 18, warned: 0, failed: 0, ...summary };
  return {
    report_version: 1,
    date,
    mode: 'daily',
    schema_version: 1,
    status: s.failed > 0 ? 'failed' : 'passed',
    rows: { hourly: 648, daily: 27 },
    summary: s,
    checks: [],
  };
}

describe('buildBadge', () => {
  it('shows the newest day and its checks, whatever the order of the reports', () => {
    expect(buildBadge([report('2026-12-18'), report('2026-12-16'), report('2026-12-17')])).toEqual({
      schemaVersion: 1,
      label: 'data',
      message: '2026-12-18 · 18/18 checks',
      color: 'brightgreen',
    });
  });

  it('turns yellow when the newest day passed with warnings', () => {
    const badge = buildBadge([report('2026-12-17'), report('2026-12-18', { total: 19, passed: 18, warned: 1 })]);
    expect(badge).toMatchObject({ message: '2026-12-18 · 18/19 checks · 1 warning', color: 'yellow' });
  });

  it('turns red when the newest day failed, even if older days passed', () => {
    const badge = buildBadge([report('2026-12-17'), report('2026-12-18', { passed: 16, failed: 2 })]);
    expect(badge).toMatchObject({ message: '2026-12-18 · 2 checks failed', color: 'red' });
  });

  it('is grey when there are no reports yet', () => {
    expect(buildBadge([])).toMatchObject({ message: 'no data yet', color: 'lightgrey' });
  });
});

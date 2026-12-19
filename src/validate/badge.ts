import type { QualityReport } from './checks.js';

/** The JSON shape read by https://shields.io/badges/endpoint-badge. */
export interface EndpointBadge {
  schemaVersion: 1;
  label: string;
  message: string;
  color: 'brightgreen' | 'yellow' | 'red' | 'lightgrey';
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * A README badge that says how fresh the lake is and whether its newest day passed its checks.
 * It is built from the newest quality report only, and holds no timestamps, so it changes only
 * when the data does (re-running a day leaves it byte-identical, like every other output).
 */
export function buildBadge(reports: readonly QualityReport[]): EndpointBadge {
  const latest = reports.reduce<QualityReport | undefined>((a, r) => (a && a.date >= r.date ? a : r), undefined);
  if (!latest) return { schemaVersion: 1, label: 'data', message: 'no data yet', color: 'lightgrey' };

  const { total, passed, warned, failed } = latest.summary;
  if (latest.status === 'failed') {
    return { schemaVersion: 1, label: 'data', message: `${latest.date} · ${plural(failed, 'check')} failed`, color: 'red' };
  }
  const checks = `${passed}/${total} checks`;
  if (warned > 0) {
    return { schemaVersion: 1, label: 'data', message: `${latest.date} · ${checks} · ${plural(warned, 'warning')}`, color: 'yellow' };
  }
  return { schemaVersion: 1, label: 'data', message: `${latest.date} · ${checks}`, color: 'brightgreen' };
}

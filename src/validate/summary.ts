import type { QualityReport } from './checks.js';

const LABEL = { pass: 'PASS', warn: 'WARN', fail: 'FAIL' } as const;

const escape = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** Markdown for $GITHUB_STEP_SUMMARY (and the terminal). Failing checks first, with examples. */
export function renderSummary(reports: readonly QualityReport[], extra: string[] = []): string {
  const failed = reports.filter((r) => r.status === 'failed');
  const lines: string[] = [];
  const totalRows = reports.reduce((n, r) => n + r.rows.hourly + r.rows.daily, 0);
  lines.push(
    failed.length
      ? `## Data quality FAILED for ${failed.length} of ${reports.length} day(s)`
      : `## Data quality passed for ${reports.length} day(s)`,
    '',
    `Rows validated: **${totalRows}** · days: ${reports.map((r) => r.date).join(', ') || 'none'}`,
    ...extra,
    '',
  );

  const shown = failed.length ? failed : reports.slice(-1);
  for (const r of shown) {
    lines.push(
      `### ${r.date} (${r.mode}) · ${r.summary.passed}/${r.summary.total} passed, ${r.summary.warned} warnings, ${r.summary.failed} failed`,
      '',
      '| Status | Check | Observed | Description |',
      '|---|---|---|---|',
    );
    const order = { fail: 0, warn: 1, pass: 2 } as const;
    for (const c of [...r.checks].sort((a, b) => order[a.status] - order[b.status])) {
      lines.push(`| ${LABEL[c.status]} | \`${c.id}\` | ${escape(c.observed)} | ${escape(c.description)} |`);
    }
    const withExamples = r.checks.filter((c) => c.examples?.length);
    if (withExamples.length) {
      lines.push('', '<details><summary>Examples of offending values</summary>', '');
      for (const c of withExamples) {
        lines.push(`- \`${c.id}\``);
        for (const e of c.examples ?? []) lines.push(`  - ${escape(e)}`);
      }
      lines.push('', '</details>');
    }
    lines.push('');
  }
  return lines.join('\n');
}

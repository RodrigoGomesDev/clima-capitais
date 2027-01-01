import { appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CITIES } from './cities.js';
import { OPEN_METEO, RUN_TIMEZONE } from './config.js';
import { assertIsoDate, dateRange, daysBetween, lastCompleteDay, localDate } from './dates.js';
import { Lake } from './load/lake.js';
import { writeManifest } from './manifest.js';
import { daysToObserve, observe } from './observe/observe.js';
import { pendingDays, runPipeline, type RunResult } from './pipeline.js';
import { transform } from './transform/run.js';
import { renderSummary } from './validate/summary.js';

const log = (message: string) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)}] ${message}\n`);

const USAGE = `Usage:
  npm run daily [-- --date YYYY-MM-DD]          previous full day in ${RUN_TIMEZONE} by default
  npm run backfill -- --from YYYY-MM-DD --to YYYY-MM-DD
  npm run observe [-- --from D --to D]          airport observations and model verification;
                                                by default the lake days still without them
  npm run transform                             rebuild marts and manifest from the lake
Options: --data <dir> (default: ./data)`;

async function report(result: RunResult, label: string): Promise<void> {
  const changed = Object.entries(result.outputs).filter(([, s]) => s !== 'unchanged').length
    + result.partitions.filter((p) => p.status !== 'unchanged').length;
  const count = (status: string) => result.partitions.filter((p) => p.status === status).length;
  const statusLine = `Partitions: ${count('created')} created, ${count('updated')} updated, ${count('unchanged')} unchanged · files changed: ${changed}`;
  const summary = renderSummary(result.reports, [statusLine]);
  process.stdout.write(`${summary}\n`);

  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (process.env.GITHUB_OUTPUT) {
    const out = [
      `label=${label}`,
      `rows=${result.rowsLoaded}`,
      `checks_passed=${result.checksPassed}`,
      `checks_total=${result.checksTotal}`,
      `status=${result.ok ? 'passed' : 'failed'}`,
    ];
    await appendFile(process.env.GITHUB_OUTPUT, `${out.join('\n')}\n`);
  }
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      date: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      data: { type: 'string', default: 'data' },
    },
  });
  const root = resolve(values.data);
  const now = new Date();
  const yesterday = lastCompleteDay(now, CITIES.map((c) => c.timezone));

  if (command === 'transform') {
    const lake = await Lake.open(root);
    try {
      const t = await transform(lake);
      const m = await writeManifest(lake);
      log(`transform: ${t.models.join(', ')} → ${JSON.stringify({ ...t.outputs, ...m })}`);
      return 0;
    } finally {
      lake.close();
    }
  }

  if (command === 'observe') {
    if (!values.from !== !values.to) throw new Error(`observe needs both --from and --to, or neither\n\n${USAGE}`);
    const dates = values.from && values.to
      ? dateRange(assertIsoDate(values.from, '--from'), assertIsoDate(values.to, '--to'))
      : await daysToObserve(root);
    const lake = await Lake.open(root);
    try {
      const result = await observe(lake, { dates, log });
      const changed = Object.values(result.partitions).filter((s) => s === 'created' || s === 'updated').length;
      log(`observe: ${dates.length} days, ${changed} partitions changed, verification ${result.verification}`);
      return 0;
    } finally {
      lake.close();
    }
  }

  let from: string;
  let to: string;
  if (command === 'daily') {
    from = to = values.date ? assertIsoDate(values.date, '--date') : yesterday;
  } else if (command === 'backfill') {
    if (!values.from || !values.to) throw new Error(`backfill needs --from and --to\n\n${USAGE}`);
    from = assertIsoDate(values.from, '--from');
    to = assertIsoDate(values.to, '--to');
    if (to > yesterday) throw new Error(`--to ${to} is not a complete day yet (latest complete day: ${yesterday})`);
    const oldest = daysBetween(from, localDate(now, RUN_TIMEZONE));
    if (oldest > OPEN_METEO.maxPastDays) {
      throw new Error(`--from ${from} is ${oldest} days ago; Open-Meteo keeps ~${OPEN_METEO.maxPastDays} past days`);
    }
  } else {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }

  // A scheduled run (no --date) also retries the days earlier runs missed; only its target can fail it.
  const catchUp = command === 'daily' && !values.date ? { dates: await pendingDays(root, to), required: to } : undefined;
  if (catchUp) from = catchUp.dates[0] ?? to;
  const result = await runPipeline({ root, from, to, mode: command, now, log, ...catchUp });
  await report(result, command === 'daily' || from === to ? to : `${from}..${to}`);
  if (!result.ok) log('run FAILED: a required day did not pass its quality checks');
  return result.ok ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    log(err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exitCode = 1;
  },
);

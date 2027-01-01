import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { pendingDays, runPipeline } from '../src/pipeline.js';
import { fakeOpenMeteo } from './support/fixtures.js';

const NOW = new Date('2026-12-19T09:17:00Z');
const silent = () => undefined;

describe('daily catch-up', () => {
  let root: string;
  const load = (date: string, fetch = fakeOpenMeteo(CITIES).fetch) =>
    runPipeline({ root, from: date, to: date, mode: 'daily', now: NOW, http: { fetch }, log: silent });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'catch-up-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('includes every day a skipped or failed run left out of the lake', async () => {
    await load('2026-12-14');
    await load('2026-12-16');
    expect(await pendingDays(root, '2026-12-18')).toEqual(['2026-12-15', '2026-12-17', '2026-12-18']);
  });

  it('is only the target when nothing is missing or the lake is empty', async () => {
    expect(await pendingDays(root, '2026-12-18')).toEqual(['2026-12-18']);
    await load('2026-12-17');
    expect(await pendingDays(root, '2026-12-18')).toEqual(['2026-12-18']);
  });

  it('does not reach past what the source still serves', async () => {
    await load('2026-09-01');
    const days = await pendingDays(root, '2026-12-18');
    expect(days[0]! >= '2026-09-19').toBe(true);
    expect(days.at(-1)).toBe('2026-12-18');
  });

  it('loads the listed days only, and an old day that still fails does not block the target', async () => {
    await load('2026-12-15');
    const api = fakeOpenMeteo(CITIES);
    const broken = (url: string) =>
      api.fetch(url).then(async (res) => {
        if (url.includes('air-quality') || !url.includes('latitude=-23.5505')) return res;
        const body = (await res.json()) as { hourly: { time: string[]; temperature_2m: number[] } };
        body.hourly.temperature_2m[body.hourly.time.indexOf('2026-12-16T12:00')] = 71;
        return Response.json(body);
      });
    const result = await runPipeline({
      root, from: '2026-12-16', to: '2026-12-18', dates: await pendingDays(root, '2026-12-18'), required: '2026-12-18',
      mode: 'daily', now: NOW, http: { fetch: broken }, log: silent,
    });
    expect(result.ok).toBe(true);
    expect([...new Set(result.partitions.map((p) => p.date))]).toEqual(['2026-12-17', '2026-12-18']);
    const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8')) as { datasets: { daily: { date: string }[] } };
    expect(manifest.datasets.daily.map((p) => p.date)).toEqual(['2026-12-15', '2026-12-17', '2026-12-18']);
  });
});

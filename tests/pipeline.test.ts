import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CITIES } from '../src/cities.js';
import { runPipeline } from '../src/pipeline.js';
import { fakeOpenMeteo } from './support/fixtures.js';

const NOW = new Date('2026-12-19T09:17:00Z'); // 06:17 in São Paulo
const silent = () => undefined;

describe('runPipeline (end to end with mocked HTTP)', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'pipeline-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('backfills a range, then re-running one of its days changes nothing', async () => {
    const api = fakeOpenMeteo(CITIES);
    const first = await runPipeline({ root, from: '2026-12-16', to: '2026-12-18', mode: 'backfill', now: NOW, http: { fetch: api.fetch }, log: silent });
    expect(first.ok).toBe(true);
    expect(api.calls).toHaveLength(54); // one request per capital and API for the whole range
    expect(first.partitions).toHaveLength(6);
    expect(first.rowsLoaded).toBe(3 * (648 + 27));
    expect(first.partitions.every((p) => p.status === 'created')).toBe(true);

    const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8')) as {
      latest_date: string;
      datasets: { hourly: { date: string; rows: number }[] };
    };
    expect(manifest.latest_date).toBe('2026-12-18');
    expect(manifest.datasets.hourly.map((p) => p.rows)).toEqual([648, 648, 648]);
    const badge = JSON.parse(await readFile(join(root, 'marts', 'badge.json'), 'utf8')) as { message: string; color: string };
    expect(badge).toMatchObject({ message: '2026-12-18 · 18/18 checks', color: 'brightgreen' });

    const again = await runPipeline({ root, from: '2026-12-18', to: '2026-12-18', mode: 'backfill', now: NOW, http: { fetch: fakeOpenMeteo(CITIES).fetch }, log: silent });
    expect(again.partitions.map((p) => p.status)).toEqual(['unchanged', 'unchanged']);
    expect(Object.values(again.outputs).every((s) => s === 'unchanged')).toBe(true);
  });

  it('does not load a day that is over in São Paulo but still running in Rio Branco', async () => {
    const api = fakeOpenMeteo(CITIES);
    // 00:30 on the 19th in São Paulo, 22:30 on the 18th in Rio Branco: two hours are still forecast.
    const now = new Date('2026-12-19T03:30:00Z');
    const result = await runPipeline({ root, from: '2026-12-18', to: '2026-12-18', mode: 'daily', now, http: { fetch: api.fetch }, log: silent });
    expect(result.ok).toBe(false);
    expect(result.partitions).toHaveLength(0);
  });

  it('does not load a day that fails its checks, but still writes its report', async () => {
    const api = fakeOpenMeteo(CITIES);
    const broken = (url: string) =>
      api.fetch(url).then(async (res) => {
        if (!url.includes('latitude=-23.5505') || url.includes('air-quality')) return res;
        const body = (await res.json()) as { hourly: { temperature_2m: number[] } };
        body.hourly.temperature_2m[12] = 71; // impossible temperature in São Paulo
        return Response.json(body);
      });
    const result = await runPipeline({ root, from: '2026-12-18', to: '2026-12-18', mode: 'daily', now: NOW, http: { fetch: broken }, log: silent });
    expect(result.ok).toBe(false);
    expect(result.partitions).toHaveLength(0);
    const report = JSON.parse(await readFile(join(root, 'quality', '2026-12-18.json'), 'utf8')) as { status: string };
    expect(report.status).toBe('failed');
    const badge = JSON.parse(await readFile(join(root, 'marts', 'badge.json'), 'utf8')) as { color: string };
    expect(badge.color).toBe('red');
  });
});

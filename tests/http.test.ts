import { describe, expect, it, vi } from 'vitest';
import { mapLimit } from '../src/extract/concurrency.js';
import { backoffDelay, getJson, HttpError } from '../src/extract/http.js';

const noSleep = { sleep: () => Promise.resolve(), random: () => 0.5 };

function sequence(...responses: (Response | Error)[]) {
  const fetch = vi.fn((_url: string, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  return fetch;
}

describe('getJson', () => {
  it('returns the parsed body on success and sends a user agent and timeout signal', async () => {
    const fetch = sequence(Response.json({ ok: 1 }));
    await expect(getJson('https://x.test/a', { fetch, ...noSleep })).resolves.toEqual({ ok: 1 });
    const init = fetch.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('user-agent')).toMatch(/clima-capitais/);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('retries 5xx, 429 and network errors with backoff, then succeeds', async () => {
    const fetch = sequence(
      new Response('busy', { status: 503 }),
      new Response('slow down', { status: 429 }),
      new TypeError('fetch failed'),
      Response.json({ ok: 2 }),
    );
    const onRetry = vi.fn();
    const sleep = vi.fn((_ms: number) => Promise.resolve());
    await expect(getJson('https://x.test/b', { fetch, sleep, random: () => 0.5, onRetry, baseDelayMs: 100 })).resolves.toEqual({ ok: 2 });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(onRetry.mock.calls.map(([i]) => (i as { reason: string }).reason)).toEqual([
      'HTTP 503: busy',
      'HTTP 429: slow down',
      'TypeError: fetch failed',
    ]);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([75, 150, 300]);
  });

  it('honours Retry-After', async () => {
    const fetch = sequence(new Response('', { status: 429, headers: { 'retry-after': '2' } }), Response.json({}));
    const sleep = vi.fn((_ms: number) => Promise.resolve());
    await getJson('https://x.test/c', { fetch, sleep });
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('does not retry other 4xx responses', async () => {
    const fetch = sequence(new Response('{"reason":"bad latitude"}', { status: 400 }));
    const err = await getJson('https://x.test/d', { fetch, ...noSleep }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 400, attempts: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('gives up after maxAttempts with the last reason', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('down', { status: 502 })));
    await expect(getJson('https://x.test/e', { fetch, maxAttempts: 3, ...noSleep })).rejects.toThrow(
      /failed after 3 attempts: HTTP 502: down/,
    );
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('turns a hung request into a timeout and retries it', async () => {
    const hang = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
      });
    const fetch = vi.fn(hang).mockImplementationOnce(hang).mockImplementationOnce(() => Promise.resolve(Response.json({ late: true })));
    await expect(getJson('https://x.test/f', { fetch, timeoutMs: 20, ...noSleep })).resolves.toEqual({ late: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('backoffDelay', () => {
  it('grows exponentially with jitter and is capped', () => {
    expect(backoffDelay(1, 500, 15_000, () => 0)).toBe(250);
    expect(backoffDelay(3, 500, 15_000, () => 1)).toBe(2000);
    expect(backoffDelay(10, 500, 15_000, () => 1)).toBe(15_000);
  });
});

describe('mapLimit', () => {
  it('keeps order and never exceeds the concurrency limit', async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapLimit([5, 1, 4, 2, 3, 0], 2, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, n));
      inFlight--;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30, 0]);
    expect(peak).toBe(2);
  });

  it('rejects a bad limit', async () => {
    await expect(mapLimit([1], 0, (n) => Promise.resolve(n))).rejects.toThrow(/positive integer/);
  });
});

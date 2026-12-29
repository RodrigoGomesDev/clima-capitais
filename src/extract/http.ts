import { HTTP_DEFAULTS } from '../config.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetch?: FetchLike;
  timeoutMs?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Injected for tests so retries do not actually wait. */
  sleep?: (ms: number) => Promise<void>;
  userAgent?: string;
  /** Injected for tests to make jitter deterministic. */
  random?: () => number;
  onRetry?: (info: { url: string; attempt: number; delayMs: number; reason: string }) => void;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status: number | undefined,
    readonly attempts: number,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Exponential backoff with "full jitter", capped at `maxDelayMs`. */
export function backoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number, random: () => number): number {
  const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
  return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}

function retryAfterMs(res: Response): number | undefined {
  const header = res.headers.get('retry-after');
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/** GET a JSON document; see `request`. */
export function getJson(url: string, options: HttpOptions = {}): Promise<unknown> {
  return request(url, 'application/json', (res) => res.json(), options);
}

/** GET a text document (CSV); see `request`. */
export function getText(url: string, options: HttpOptions = {}): Promise<string> {
  return request(url, 'text/plain', (res) => res.text(), options);
}

/**
 * GET a document with a per-attempt timeout and retries on network errors,
 * timeouts, 429 and 5xx. Other 4xx responses fail immediately: retrying a bad
 * request only adds load to a free public API.
 */
async function request<T>(url: string, accept: string, read: (res: Response) => Promise<T>, options: HttpOptions): Promise<T> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? HTTP_DEFAULTS.timeoutMs;
  const maxAttempts = options.maxAttempts ?? HTTP_DEFAULTS.maxAttempts;
  const baseDelayMs = options.baseDelayMs ?? HTTP_DEFAULTS.baseDelayMs;
  const maxDelayMs = options.maxDelayMs ?? HTTP_DEFAULTS.maxDelayMs;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let lastReason = 'unknown error';
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let delayHint: number | undefined;
    try {
      const res = await fetchImpl(url, {
        headers: { accept, 'user-agent': options.userAgent ?? HTTP_DEFAULTS.userAgent },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return await read(res);

      lastStatus = res.status;
      const body = (await res.text().catch(() => '')).slice(0, 300);
      lastReason = `HTTP ${res.status}${body ? `: ${body}` : ''}`;
      if (!RETRYABLE_STATUS.has(res.status)) {
        throw new HttpError(`GET ${url} failed: ${lastReason}`, url, res.status, attempt);
      }
      delayHint = retryAfterMs(res);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const e = err as Error;
      lastReason = e.name === 'TimeoutError' ? `timed out after ${timeoutMs} ms` : `${e.name}: ${e.message}`;
      lastStatus = undefined;
    }

    if (attempt < maxAttempts) {
      const delayMs = Math.min(maxDelayMs, delayHint ?? backoffDelay(attempt, baseDelayMs, maxDelayMs, random));
      options.onRetry?.({ url, attempt, delayMs, reason: lastReason });
      await sleep(delayMs);
    }
  }

  throw new HttpError(`GET ${url} failed after ${maxAttempts} attempts: ${lastReason}`, url, lastStatus, maxAttempts);
}

import type { MiddlewareHandler } from 'hono';

export interface RateLimitConfig {
  bucket: string;
  capacity: number;
  refillPerSecond: number;
  nowMs?: () => number;
  maxEntries?: number;
  trustCloudflareHeader?: boolean;
}

interface BucketState {
  tokens: number;
  lastRefillMs: number;
}

function extractClientIp(
  getHeader: (name: string) => string | undefined,
  trustCloudflareHeader = true,
): string {
  if (trustCloudflareHeader) {
    const cfIp = getHeader('cf-connecting-ip')?.trim();
    if (cfIp) return cfIp;

    const xff = getHeader('x-forwarded-for');
    if (xff) {
      const first = xff.split(',')[0]?.trim();
      if (first) return first;
    }
  } else {
    const xff = getHeader('x-forwarded-for');
    if (xff) {
      const parts = xff
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
      const rightmost = parts[parts.length - 1];
      if (rightmost) return rightmost;
    }
  }

  const realIp = getHeader('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'unknown';
}

export function createRateLimitMiddleware(config: RateLimitConfig): MiddlewareHandler {
  const capacity = Math.max(1, config.capacity);
  const refillPerSecond = Math.max(0.001, config.refillPerSecond);
  const nowMs = config.nowMs ?? (() => Date.now());
  const maxEntries = config.maxEntries ?? 10_000;
  const buckets = new Map<string, BucketState>();

  function pruneIfNeeded(now: number): void {
    if (buckets.size < maxEntries) return;
    // Remove stale full buckets first, then oldest entries (Map preserves insertion order)
    const fullRefillMs = (capacity / refillPerSecond) * 1000;
    for (const [key, state] of buckets) {
      if (now - state.lastRefillMs >= fullRefillMs) {
        buckets.delete(key);
      }
      if (buckets.size < maxEntries) return;
    }
    while (buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  const trustCloudflareHeader = config.trustCloudflareHeader ?? true;

  return async (c, next) => {
    const now = nowMs();
    const ip = extractClientIp((name) => c.req.header(name), trustCloudflareHeader);
    const key = `${config.bucket}:${ip}`;

    let state = buckets.get(key);
    if (!state) {
      pruneIfNeeded(now);
      state = { tokens: capacity, lastRefillMs: now };
    } else {
      const elapsedSec = Math.max(0, (now - state.lastRefillMs) / 1000);
      const refilled = Math.min(capacity, state.tokens + elapsedSec * refillPerSecond);
      state = { tokens: refilled, lastRefillMs: now };
      // Refresh LRU insertion order
      buckets.delete(key);
    }

    if (state.tokens < 1) {
      buckets.set(key, state);
      const retryAfterSeconds = Math.max(1, Math.ceil((1 - state.tokens) / refillPerSecond));
      c.header('Retry-After', String(retryAfterSeconds));
      return c.json({ error: 'Too many requests' }, 429);
    }

    state.tokens -= 1;
    buckets.set(key, state);
    return next();
  };
}

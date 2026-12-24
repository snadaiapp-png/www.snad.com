/**
 * V4.1 §3 — shared in-memory sliding-window rate limiter.
 * Process-local (single-instance deployments / staging). For multi-instance
 * production, swap the store for Redis — interface stays identical.
 */
type Bucket = number[];
const buckets = new Map<string, Bucket>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    buckets.set(key, arr);
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - arr[0])) / 1000));
    return { allowed: false, retryAfterSec, remaining: 0 };
  }
  arr.push(now);
  buckets.set(key, arr);
  // retention guard: drop fully-expired buckets when the map grows large
  if (buckets.size > 10_000) {
    for (const [k, v] of buckets) {
      if (v.every((t) => now - t >= windowMs)) buckets.delete(k);
    }
  }
  return { allowed: true, retryAfterSec: 0, remaining: limit - arr.length };
}

/**
 * Peek WITHOUT consuming a slot — used to enforce "blocked due to past
 * failures" state before an attempt (brute-force lockout pattern).
 */
export function isBlocked(key: string, limit: number, windowMs: number, now: number = Date.now()): boolean {
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  return arr.length >= limit;
}

export function resetRateLimiter(): void {
  buckets.clear();
}

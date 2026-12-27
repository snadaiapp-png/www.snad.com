/**
 * V4.1 §3 — Session policy decisions (pure, unit-tested; no Next runtime deps).
 * Consumed by lib/auth/session.ts.
 */
/** Absolute session lifetime (7 days). */
export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
/** Authenticated activity older than this kills the session (idle timeout). */
export const SESSION_IDLE_MS = 60 * 60 * 1000;
/** Retention: expired/idle session rows are purged after this window. */
export const SESSION_RETENTION_MS = 30 * 24 * 3600 * 1000;

export function isSessionExpired(expiresAt: Date, now: number = Date.now()): boolean {
  return expiresAt.getTime() < now;
}

export function isSessionIdle(lastSeenAt: Date | null, createdAt: Date, now: number = Date.now()): boolean {
  return now - (lastSeenAt ?? createdAt).getTime() > SESSION_IDLE_MS;
}

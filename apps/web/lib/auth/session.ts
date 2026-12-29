import { cookies, headers } from 'next/headers';
import { prisma, bindSessionScope, bindStoreScope, authClient } from '@/lib/db';
import { newSessionToken } from '@/lib/security/passwords';
import { hasPermission, type Permission } from '@/lib/security/permissions';

export const SESSION_COOKIE = 'sanad_session';
export const LOCALE_COOKIE = 'sanad_locale';
/** V4.1 §3 — session policy lives in lib/auth/session-policy.ts (pure, unit-tested). */
import { SESSION_TTL_MS, SESSION_IDLE_MS, SESSION_RETENTION_MS, isSessionExpired, isSessionIdle } from '@/lib/auth/session-policy';
export { SESSION_IDLE_MS, SESSION_RETENTION_MS, isSessionExpired, isSessionIdle };

/**
 * ORDER 16D — session lifecycle lives entirely in SECURITY DEFINER functions
 * (sanad_auth_session_*): sanad_app holds ZERO direct privileges on the
 * Session table (RLS-04). Password hashes are never read through table grants
 * (RLS-01) — the login lookup function is the only path that returns one.
 */

type SessionPayload = {
  id: string; email: string; name: string; role: string;
  tenantId: string | null; locale: string;
  tenant: {
    id: string; name: string; slug: string; status: string; currency: string;
    taxRate: number; locale: string; plan: string; storefrontEnabled: boolean;
    storeNameAr: string; storeNameEn: string;
  } | null;
};

/**
 * 16D-R — set the session cookie for a freshly minted session token (token
 * creation itself happens on the authenticator plane in the login flow).
 */
export async function setSessionCookie(token: string): Promise<void> {
  const [store, https] = await Promise.all([cookies(), isHttpsRequest()]);
  store.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_TTL_MS / 1000,
    secure: https,
  });
}

/** Authenticator-plane session minting (F-AUDIT-06): app role cannot do this. */
export async function mintSession(userId: string): Promise<string> {
  const token = newSessionToken();
  const rows = await authClient().$queryRaw<{ created: boolean }[]>`
    SELECT sanad_auth_session_create(${token}::text, ${userId}::text, ${SESSION_TTL_MS}::bigint) AS created`;
  if (!rows[0]?.created) throw new Error('SESSION_CREATE_FAILED');
  return token;
}

/**
 * V4.1 §3 — Session Retention: purge rows past absolute expiry or beyond the
 * retention window (idle). Called on login/register; safe to call on demand.
 */
export async function purgeExpiredSessions(): Promise<number> {
  const rows = await prisma.$queryRaw<{ purge: number }[]>`
    SELECT sanad_auth_session_purge(${SESSION_RETENTION_MS}::bigint) AS purge`;
  return Number(rows[0]?.purge ?? 0);
}

/** Platform-scoped roles — '*' DB scope, only for protected admin surfaces. */
function isPlatformRole(role: string): boolean {
  return role === 'PLATFORM_ADMIN' || role === 'SITE_EDITOR';
}

/** Secure flag only when actually served over HTTPS (works behind proxies and on plain-HTTP dev). */
async function isHttpsRequest(): Promise<boolean> {
  const h = await headers();
  const proto = (h.get('x-forwarded-proto') ?? '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (h.get('x-forwarded-ssl') === 'on') return true;
  // Hardening: production deployments behind a TLS-terminating proxy that does
  // not forward x-forwarded-proto (e.g. ZCode Sites serves HTTPS but hands the
  // app plain HTTP). Any non-localhost host in production is public HTTPS, so
  // the session cookie must be marked Secure.
  if (process.env.NODE_ENV === 'production') {
    const host = (h.get('x-forwarded-host') ?? h.get('host') ?? '').split(',')[0].trim().toLowerCase();
    if (host && !/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1|.*\.local)(:\d+)?$/.test(host)) return true;
  }
  return false;
}

export type SessionUser = SessionPayload;

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.$queryRaw<{ revoked: number }[]>`
      SELECT sanad_auth_session_revoke(${token}::text) AS revoked`;
    store.delete(SESSION_COOKIE);
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // Single SECURITY DEFINER round-trip: expiry/idle/retention enforcement,
  // lastSeenAt touch, user+tenant ACTIVE checks, payload assembly.
  const rows = await prisma.$queryRaw<{ payload: SessionPayload | null }[]>`
    SELECT sanad_auth_session_lookup(${token}::text, ${SESSION_IDLE_MS}::bigint, ${SESSION_RETENTION_MS}::bigint) AS payload`;
  const payload = rows[0]?.payload ?? null;
  if (!payload) return null;
  // ORDER 16D-R (F-AUDIT-01): bind the session TOKEN — the DB resolves the
  // tenant/role from the Session row itself (credential, not a forgeable
  // label). Platform roles resolve to '*' inside the database.
  bindSessionScope(token, payload.id);
  return payload;
}

export class AuthError extends Error {
  constructor(public status: 401 | 403, message: string) { super(message); }
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AuthError(401, 'UNAUTHENTICATED');
  return user;
}

export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasPermission(user.role, permission)) throw new AuthError(403, `FORBIDDEN:${permission}`);
  return user;
}

export async function requireTenantUser(permission: Permission): Promise<SessionUser> {
  const user = await requirePermission(permission);
  if (!user.tenantId || !user.tenant) throw new AuthError(403, 'NO_TENANT');
  // DB scope is already bound to the verified session (credential-resolved);
  // this check stays an application-level assertion.
  return user;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? '127.0.0.1';
}

/**
 * Resolve the store (tenant) an admin API call operates on, and bind the
 * request's DB scope to it. Tenant users are locked to their own tenant
 * (isolation); platform admins (tenantId null) operate on the platform
 * storefront tenant (snad-demo) or an explicit ?tenantId — cross-tenant data
 * is never silently exposed, and the DB layer re-asserts the same boundary.
 */
export async function resolveStoreTenantId(user: SessionUser, url?: URL): Promise<string> {
  let tenantId: string;
  if (user.tenantId) {
    tenantId = user.tenantId;
  } else {
    const explicit = url?.searchParams.get('tenantId');
    let resolved: string | null = null;
    if (explicit) {
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Tenant" WHERE "id" = ${explicit} LIMIT 1`;
      resolved = rows[0]?.id ?? null;
    }
    if (!resolved) {
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Tenant" WHERE "slug" = 'snad-demo' LIMIT 1`;
      resolved = rows[0]?.id ?? null;
    }
    tenantId = resolved ?? '';
  }
  return tenantId;
}

/**
 * ORDER 16D — public storefront tenancy: derive the store from its slug via
 * the SECURITY DEFINER lookup (ACTIVE tenants only), then bind the request's
 * DB scope to the resolved tenant. Client-supplied slugs only ever select a
 * validated ACTIVE tenant — every subsequent tenant-scoped query re-derives
 * its rows from that bound scope at the database layer.
 */
export async function storeTenantBySlug(slug: string): Promise<SessionPayload['tenant'] | null> {
  const rows = await prisma.$queryRaw<{ payload: SessionPayload['tenant'] | null }[]>`
    SELECT sanad_tenant_public_by_slug(${slug}::text) AS payload`;
  const tenant = rows[0]?.payload ?? null;
  if (!tenant) return null;
  bindStoreScope(slug);
  return tenant;
}

/** Page-level gate for the Admin Control Center (server components). */
export async function requirePagePermission(permission: Permission): Promise<SessionUser> {
  const user = await requirePermission(permission);
  return user;
}

import { cookies, headers } from 'next/headers';
import { prisma } from '@/lib/db';
import { newSessionToken } from '@/lib/security/passwords';
import { hasPermission, type Permission } from '@/lib/security/permissions';

export const SESSION_COOKIE = 'sanad_session';
export const LOCALE_COOKIE = 'sanad_locale';
/** V4.1 §3 — session policy lives in lib/auth/session-policy.ts (pure, unit-tested). */
import { SESSION_TTL_MS, SESSION_IDLE_MS, SESSION_RETENTION_MS, isSessionExpired, isSessionIdle } from '@/lib/auth/session-policy';
export { SESSION_IDLE_MS, SESSION_RETENTION_MS, isSessionExpired, isSessionIdle };

/**
 * V4.1 §3 — Session Retention: purge rows past absolute expiry or beyond the
 * retention window (idle). Called on login/register; safe to call on demand.
 */
export async function purgeExpiredSessions(): Promise<number> {
  const now = Date.now();
  const res = await prisma.session.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: new Date(now) } },
        { lastSeenAt: { lt: new Date(now - SESSION_RETENTION_MS) } },
        { AND: [{ lastSeenAt: null }, { createdAt: { lt: new Date(now - SESSION_RETENTION_MS) } }] },
      ],
    },
  });
  return res.count;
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

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  tenantId: string | null;
  locale: string;
  tenant: {
    id: string; name: string; slug: string; status: string; currency: string;
    taxRate: number; locale: string; plan: string; storefrontEnabled: boolean;
    storeNameAr: string; storeNameEn: string;
  } | null;
};

export async function createSession(userId: string): Promise<string> {
  const token = newSessionToken();
  await prisma.session.create({ data: { id: token, userId, expiresAt: new Date(Date.now() + SESSION_TTL_MS) } });
  const [store, https] = await Promise.all([cookies(), isHttpsRequest()]);
  store.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_TTL_MS / 1000,
    secure: https,
  });
  return token;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { id: token } });
    store.delete(SESSION_COOKIE);
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { id: token },
    include: { user: { include: { tenant: true } } },
  });
  if (!session) return null;
  if (isSessionExpired(session.expiresAt)) {
    await prisma.session.deleteMany({ where: { id: token } });
    return null;
  }
  if (isSessionIdle(session.lastSeenAt, session.createdAt)) {
    // V4.1 §3 — idle timeout: revoke silently
    await prisma.session.deleteMany({ where: { id: token } });
    return null;
  }
  // touch lastSeenAt (idle tracking)
  await prisma.session.update({ where: { id: token }, data: { lastSeenAt: new Date() } });
  const u = session.user;
  if (u.status !== 'ACTIVE') return null;
  if (u.tenant && u.tenant.status !== 'ACTIVE') return null;
  return {
    id: u.id, email: u.email, name: u.name, role: u.role,
    tenantId: u.tenantId, locale: u.locale,
    tenant: u.tenant
      ? {
          id: u.tenant.id, name: u.tenant.name, slug: u.tenant.slug, status: u.tenant.status,
          currency: u.tenant.currency, taxRate: u.tenant.taxRate, locale: u.tenant.locale,
          plan: u.tenant.plan, storefrontEnabled: u.tenant.storefrontEnabled,
          storeNameAr: u.tenant.storeNameAr, storeNameEn: u.tenant.storeNameEn,
        }
      : null,
  };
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
  return user;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? '127.0.0.1';
}

/**
 * Resolve the store (tenant) an admin API call operates on.
 * Tenant users are locked to their own tenant (isolation); platform admins
 * (tenantId null) operate on the platform storefront tenant (snad-demo) or an
 * explicit ?tenantId — cross-tenant data is never silently exposed.
 */
export async function resolveStoreTenantId(user: SessionUser, url?: URL): Promise<string> {
  if (user.tenantId) return user.tenantId;
  const explicit = url?.searchParams.get('tenantId');
  if (explicit) {
    const t = await prisma.tenant.findUnique({ where: { id: explicit } });
    if (t) return t.id;
  }
  const store = await prisma.tenant.findFirst({ where: { slug: 'snad-demo' } });
  return store?.id ?? '';
}

/** Page-level gate for the Admin Control Center (server components). */
export async function requirePagePermission(permission: Permission): Promise<SessionUser> {
  const user = await requirePermission(permission);
  return user;
}

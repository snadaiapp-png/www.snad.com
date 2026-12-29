import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, authClient, withRequestScope } from '@/lib/db';
import { verifyPassword, newSessionToken } from '@/lib/security/passwords';
import { setSessionCookie, clientIp, purgeExpiredSessions } from '@/lib/auth/session';
import { SESSION_TTL_MS } from '@/lib/auth/session-policy';
import { audit } from '@/lib/audit';
import { ADMIN_CENTER_ROLES, type Role } from '@/lib/security/permissions';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { rateLimit, isBlocked } from '@/lib/security/rate-limit';

const schema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(1).max(100),
});

type LookupPayload = {
  id: string; tenantId: string | null; email: string; passwordHash: string;
  name: string; role: string; status: string; locale: string;
  tenant: { id: string; status: string } | null;
};

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { email, password } = parsed.data;

    // V4.1 §3 — brute-force lockout: only FAILED attempts consume slots.
    // Successful logins are never limited (standard anti-brute-force pattern).
    const ipKey = `login:fail:ip:${clientIp(req)}`;
    const emailKey = `login:fail:email:${email.toLowerCase()}`;
    if (isBlocked(ipKey, 10, 15 * 60_000) || isBlocked(emailKey, 5, 15 * 60_000)) {
      await audit({ action: 'SECURITY', entity: 'User', entityId: email, ip: clientIp(req), meta: { email, event: 'LOGIN_RATE_LIMITED' } });
      return fail(429, 'RATE_LIMITED');
    }

    // V4.1 §3 — retention sweep piggybacks on authentication traffic
    await purgeExpiredSessions();

    // ORDER 16D-R (F-AUDIT-06): the login lookup + session minting run on the
    // dedicated authenticator plane — sanad_app holds NO EXECUTE on either
    // function, so SQL injection as the application identity can neither read
    // password hashes nor mint sessions.
    const auth = authClient();
    const rows = await auth.$queryRaw<{ payload: LookupPayload | null }[]>`
      SELECT sanad_auth_lookup_user_by_email(${email}::text) AS payload`;
    const user = rows[0]?.payload ?? null;
    if (!user || !verifyPassword(password, user.passwordHash)) {
      // consume failure slots (the only thing that can trip the limiter)
      rateLimit(ipKey, 10, 15 * 60_000);
      rateLimit(emailKey, 5, 15 * 60_000);
      await audit({ action: 'LOGIN_FAILED', entity: 'User', entityId: email, ip: clientIp(req), meta: { email } });
      return fail(401, 'INVALID_CREDENTIALS');
    }
    if (user.status !== 'ACTIVE') {
      await audit({ tenantId: user.tenantId, userId: user.id, action: 'SECURITY', entity: 'User', entityId: user.id, meta: { event: 'LOGIN_SUSPENDED' }, ip: clientIp(req) });
      return fail(403, 'ACCOUNT_SUSPENDED');
    }
    if (user.tenant && user.tenant.status !== 'ACTIVE') {
      await audit({ tenantId: user.tenantId, userId: user.id, action: 'SECURITY', entity: 'Tenant', entityId: user.tenantId!, meta: { event: 'LOGIN_TENANT_SUSPENDED' }, ip: clientIp(req) });
      return fail(403, 'TENANT_SUSPENDED');
    }

    const token = newSessionToken();
    const created = await auth.$queryRaw<{ created: boolean }[]>`
      SELECT sanad_auth_session_create(${token}::text, ${user.id}::text, ${SESSION_TTL_MS}::bigint) AS created`;
    if (!created[0]?.created) throw new Error('SESSION_CREATE_FAILED');
    await setSessionCookie(token);
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'LOGIN', entity: 'User', entityId: user.id, ip: clientIp(req) });
    return ok({ id: user.id, name: user.name, role: user.role, redirect: ADMIN_CENTER_ROLES.includes(user.role as Role) ? '/admin' : '/dashboard' });
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

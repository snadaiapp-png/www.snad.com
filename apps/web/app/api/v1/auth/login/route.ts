import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { verifyPassword } from '@/lib/security/passwords';
import { createSession, clientIp, purgeExpiredSessions } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ADMIN_CENTER_ROLES, type Role } from '@/lib/security/permissions';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { rateLimit } from '@/lib/security/rate-limit';

const schema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(1).max(100),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { email, password } = parsed.data;

    // V4.1 §3 — brute-force rate limiting (per IP and per account)
    const ipLimit = rateLimit(`login:ip:${clientIp(req)}`, 10, 15 * 60_000);
    const emailLimit = rateLimit(`login:email:${email.toLowerCase()}`, 5, 15 * 60_000);
    if (!ipLimit.allowed || !emailLimit.allowed) {
      await audit({ action: 'SECURITY', entity: 'User', entityId: email, ip: clientIp(req), meta: { email, event: 'LOGIN_RATE_LIMITED' } });
      return fail(429, 'RATE_LIMITED');
    }

    // V4.1 §3 — retention sweep piggybacks on authentication traffic
    await purgeExpiredSessions();

    const user = await prisma.user.findUnique({ where: { email }, include: { tenant: true } });
    if (!user || !verifyPassword(password, user.passwordHash)) {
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

    await createSession(user.id);
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'LOGIN', entity: 'User', entityId: user.id, ip: clientIp(req) });
    return ok({ id: user.id, name: user.name, role: user.role, redirect: ADMIN_CENTER_ROLES.includes(user.role as Role) ? '/admin' : '/dashboard' });
  } catch (e) {
    return handleApiError(e);
  }
}

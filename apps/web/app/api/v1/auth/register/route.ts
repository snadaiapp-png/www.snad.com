import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { hashPassword } from '@/lib/security/passwords';
import { clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { rateLimit } from '@/lib/security/rate-limit';
import { purgeExpiredSessions } from '@/lib/auth/session';

const schema = z.object({
  orgName: z.string().min(2).max(120),
  name: z.string().min(2).max(120),
  email: z.string().email().max(190),
  password: z.string().min(8).max(100),
  locale: z.enum(['ar', 'en']).optional().default('ar'),
});

function slugify(org: string): string {
  const base = org.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  return `${base || 'org'}-${Math.random().toString(36).slice(2, 7)}`;
}

type RegisterResult = { tenantId: string; userId: string; slug: string };

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { orgName, name, email, password, locale } = parsed.data;

    // V4.1 §3 — registration rate limiting (per IP) + retention sweep.
    // 20/h per IP: aggressive enough against mass account creation, yet
    // compatible with repeated test-suite runs from one address.
    const ipLimit = rateLimit(`register:ip:${clientIp(req)}`, 20, 3600_000);
    if (!ipLimit.allowed) return fail(429, 'RATE_LIMITED');
    await purgeExpiredSessions();

    // ORDER 16D: tenant + OWNER user creation is one SECURITY DEFINER call
    // (sanad_auth_register_tenant_owner) — tenant/user rows are not directly
    // insertable by the unauthenticated context. Bounded deterministic slug
    // retries (3), no masking of unknown errors.
    let result: RegisterResult | null = null;
    for (let attempt = 0; attempt < 3 && !result; attempt++) {
      try {
        const rows = await prisma.$queryRaw<{ payload: RegisterResult }[]>`
          SELECT sanad_auth_register_tenant_owner(
            ${orgName}::text, ${slugify(orgName)}::text, ${locale}::text,
            ${name}::text, ${email}::text, ${hashPassword(password)}::text) AS payload`;
        result = rows[0]?.payload ?? null;
      } catch (e) {
        const msg = String((e as { message?: string }).message ?? e);
        if (msg.includes('EMAIL_TAKEN')) return fail(409, 'EMAIL_TAKEN');
        if (msg.includes('SLUG_TAKEN')) continue; // regenerate slug and retry
        throw e;
      }
    }
    if (!result) return fail(409, 'ORG_SLUG_UNAVAILABLE');
    const tenant = { id: result.tenantId, slug: result.slug };
    const user = { id: result.userId };

    await audit({ tenantId: tenant.id, userId: user.id, action: 'SYSTEM', entity: 'Tenant', entityId: tenant.id, meta: { event: 'REGISTER', orgName }, ip: clientIp(req) });
    return ok({ tenantSlug: tenant.slug, userId: user.id }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

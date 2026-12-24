import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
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

export async function POST(req: NextRequest) {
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

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) return fail(409, 'EMAIL_TAKEN');

    const tenant = await prisma.tenant.create({
      data: { name: orgName, slug: slugify(orgName), locale, plan: 'GROWTH', status: 'ACTIVE' },
    });
    const user = await prisma.user.create({
      data: { tenantId: tenant.id, email, passwordHash: hashPassword(password), name, role: 'OWNER', locale },
    });
    await audit({ tenantId: tenant.id, userId: user.id, action: 'SYSTEM', entity: 'Tenant', entityId: tenant.id, meta: { event: 'REGISTER', orgName }, ip: clientIp(req) });
    return ok({ tenantSlug: tenant.slug, userId: user.id }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

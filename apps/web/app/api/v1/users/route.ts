import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { hashPassword } from '@/lib/security/passwords';

async function GET_impl() {
  try {
    const user = await requireTenantUser('users.view');
    const tenantId = user.tenantId!;
    const rows = await prisma.user.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, name: true, email: true, role: true, status: true, phone: true, createdAt: true,
      },
    });
    // RLS-04: session counts via SECURITY DEFINER aggregate (no direct reads).
    const counts = rows.length > 0
      ? await prisma.$queryRaw<{ payload: Record<string, number> }[]>`
          SELECT sanad_session_counts(${rows.map((r) => r.id)}::text[]) AS payload`
      : [{ payload: {} }];
    const countMap = counts[0]?.payload ?? {};
    return ok({ items: rows.map((u) => ({ ...u, activeSessions: countMap[u.id] ?? 0 })) });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(190),
  password: z.string().min(8).max(100),
  role: z.enum(['OWNER', 'MANAGER', 'SALES', 'SUPPORT']),
  phone: z.string().max(30).optional().or(z.literal('')),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('users.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const exists = await prisma.user.findUnique({ where: { email: d.email }, select: { id: true } });
    if (exists) return fail(409, 'EMAIL_TAKEN');

    const created = await prisma.user.create({
      // explicit select: RETURNING * would demand SELECT on passwordHash (denied)

      data: {
        tenantId, name: d.name, email: d.email, passwordHash: hashPassword(d.password),
        role: d.role, phone: d.phone || null, status: 'ACTIVE',
      },
      select: { id: true, name: true, email: true, role: true },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'User', entityId: created.id, meta: { email: d.email, role: d.role }, ip: clientIp(req) });
    return ok({ id: created.id, name: created.name, email: created.email, role: created.role }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

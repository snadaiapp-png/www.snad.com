import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { hashPassword } from '@/lib/security/passwords';

export async function GET() {
  try {
    const user = await requireTenantUser('users.view');
    const tenantId = user.tenantId!;
    const rows = await prisma.user.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, name: true, email: true, role: true, status: true, phone: true, createdAt: true,
        _count: { select: { sessions: true } },
      },
    });
    return ok({ items: rows.map((u) => ({ ...u, activeSessions: u._count.sessions })) });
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

export async function POST(req: NextRequest) {
  try {
    const user = await requireTenantUser('users.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const exists = await prisma.user.findUnique({ where: { email: d.email } });
    if (exists) return fail(409, 'EMAIL_TAKEN');

    const created = await prisma.user.create({
      data: {
        tenantId, name: d.name, email: d.email, passwordHash: hashPassword(d.password),
        role: d.role, phone: d.phone || null, status: 'ACTIVE',
      },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'User', entityId: created.id, meta: { email: d.email, role: d.role }, ip: clientIp(req) });
    return ok({ id: created.id, name: created.name, email: created.email, role: created.role }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

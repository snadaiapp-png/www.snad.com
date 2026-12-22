import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { hashPassword } from '@/lib/security/passwords';

// Platform-level user management (Super Admin): all users incl. site editors.
export async function GET(req: NextRequest) {
  try {
    await requirePermission('admin.platform');
    const url = new URL(req.url);
    const { page, pageSize, skip, take } = paginationParams(url, 20);
    const q = (url.searchParams.get('q') ?? '').trim();
    const role = url.searchParams.get('role') ?? '';
    const where = {
      ...(role && role !== 'ALL' ? { role } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: { id: true, name: true, email: true, role: true, status: true, tenantId: true, createdAt: true, _count: { select: { sessions: true } } },
      }),
      prisma.user.count({ where }),
    ]);
    return ok({ items: rows.map((u) => ({ ...u, activeSessions: u._count.sessions })), page, pageSize, total });
  } catch (e) {
    return handleApiError(e);
  }
}

// Create a platform-level account (e.g. SITE_EDITOR) — password never logged.
const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(190),
  password: z.string().min(10).max(100),
  role: z.enum(['SITE_EDITOR', 'PLATFORM_ADMIN']),
});

export async function POST(req: NextRequest) {
  try {
    const admin = await requirePermission('admin.platform');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const exists = await prisma.user.findUnique({ where: { email: d.email } });
    if (exists) return fail(409, 'EMAIL_TAKEN');
    const created = await prisma.user.create({
      data: {
        email: d.email, name: d.name, role: d.role, tenantId: null,
        passwordHash: hashPassword(d.password), status: 'ACTIVE',
      },
      select: { id: true, name: true, email: true, role: true, status: true, createdAt: true },
    });
    await audit({
      userId: admin.id, action: 'CREATE', entity: 'User', entityId: created.id,
      meta: { email: d.email, role: d.role, scope: 'platform' }, ip: clientIp(req),
    });
    return ok(created, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  id: z.string().min(6),
  action: z.enum(['suspend', 'activate', 'revoke_sessions']),
});

export async function PATCH(req: NextRequest) {
  try {
    const admin = await requirePermission('admin.platform');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, action } = parsed.data;
    if (id === admin.id && action === 'suspend') return fail(409, 'CANNOT_MODIFY_SELF');
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) return fail(404, 'NOT_FOUND');
    if (target.tenantId) return fail(409, 'TENANT_USER_USE_TENANT_CONSOLE');

    if (action === 'revoke_sessions') {
      await prisma.session.deleteMany({ where: { userId: id } });
    } else {
      await prisma.user.update({ where: { id }, data: { status: action === 'suspend' ? 'SUSPENDED' : 'ACTIVE' } });
    }
    await audit({
      userId: admin.id, action: 'STATUS_CHANGE', entity: 'User', entityId: id,
      meta: { action, targetEmail: target.email }, ip: clientIp(req),
    });
    return ok({ done: true });
  } catch (e) {
    return handleApiError(e);
  }
}

import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { hashPassword } from '@/lib/security/passwords';

// Platform-level user management (Super Admin): all users incl. site editors.
async function GET_impl(req: NextRequest) {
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
        select: { id: true, name: true, email: true, role: true, status: true, tenantId: true, createdAt: true },
      }),
      prisma.user.count({ where }),
    ]);
    // RLS-04: session counts via SECURITY DEFINER aggregate (no direct reads).
    const ids = rows.map((u) => u.id);
    const counts = ids.length > 0
      ? await prisma.$queryRaw<{ payload: Record<string, number> }[]>`
          SELECT sanad_session_counts(${ids}::text[]) AS payload`
      : [{ payload: {} }];
    const countMap = counts[0]?.payload ?? {};
    return ok({ items: rows.map((u) => ({ ...u, activeSessions: countMap[u.id] ?? 0 })), page, pageSize, total });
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

async function POST_impl(req: NextRequest) {
  try {
    const admin = await requirePermission('admin.platform');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const exists = await prisma.user.findUnique({ where: { email: d.email }, select: { id: true } });
    if (exists) return fail(409, 'EMAIL_TAKEN');
    // ORDER 16D: platform accounts are created through the SECURITY DEFINER
    // factory (role allowlist enforced at the database layer too).
    let createdId: string | null = null;
    try {
      const rows = await prisma.$queryRaw<{ payload: string }[]>`
        SELECT sanad_admin_create_platform_user(
          ${d.email}::text, ${d.name}::text, ${d.role}::text, ${hashPassword(d.password)}::text) AS payload`;
      createdId = rows[0]?.payload ?? null;
    } catch (e) {
      const msg = String((e as { message?: string }).message ?? e);
      if (msg.includes('EMAIL_TAKEN')) return fail(409, 'EMAIL_TAKEN');
      if (msg.includes('ROLE_NOT_ALLOWED')) return fail(422, 'ROLE_NOT_ALLOWED');
      throw e;
    }
    const created = { id: createdId as string, name: d.name, email: d.email, role: d.role, status: 'ACTIVE', createdAt: new Date() };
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

async function PATCH_impl(req: NextRequest) {
  try {
    const admin = await requirePermission('admin.platform');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, action } = parsed.data;
    if (id === admin.id && action === 'suspend') return fail(409, 'CANNOT_MODIFY_SELF');
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, tenantId: true, status: true, email: true } });
    if (!target) return fail(404, 'NOT_FOUND');
    if (target.tenantId) return fail(409, 'TENANT_USER_USE_TENANT_CONSOLE');

    if (action === 'revoke_sessions') {
      // RLS-04: revocation is a SECURITY DEFINER lifecycle operation.
      await prisma.$queryRaw<{ revoked: number }[]>`
        SELECT sanad_auth_session_revoke_all(${id}::text) AS revoked`;
    } else {
      await prisma.user.update({ where: { id }, data: { status: action === 'suspend' ? 'SUSPENDED' : 'ACTIVE' }, select: { id: true, status: true } });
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

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

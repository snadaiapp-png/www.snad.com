import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireUser, requirePermission } from '@/lib/auth/session';
import { hashPassword, verifyPassword } from '@/lib/security/passwords';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { permissionsFor } from '@/lib/security/permissions';

async function GET_impl() {
  try {
    const user = await requireUser();
    return ok({
      user: { id: user.id, email: user.email, name: user.name, role: user.role, tenantId: user.tenantId, locale: user.locale },
      tenant: user.tenant,
      permissions: permissionsFor(user.role),
    });
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().max(30).optional().nullable(),
  locale: z.enum(['ar', 'en']).optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).max(100).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('profile.manage');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { name, phone, locale, currentPassword, newPassword } = parsed.data;

    // RLS-01: the SELECT grant on "User" excludes passwordHash — every read
    // must name its columns explicitly (SELECT * is denied by the column-level
    // grant and surfaced as a 500 before ORDER 17-R2 §4 fixed it). Self password
    // verification uses the SECURITY DEFINER hash accessor.
    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, name: true, phone: true, locale: true, status: true },
    });
    if (!dbUser) return fail(404, 'USER_NOT_FOUND');

    if (newPassword) {
      if (!currentPassword) return fail(400, 'WRONG_PASSWORD');
      const hashRows = await prisma.$queryRaw<{ payload: string | null }[]>`
        SELECT sanad_auth_self_hash(${user.id}::text) AS payload`;
      const storedHash = hashRows[0]?.payload ?? null;
      if (!storedHash || !verifyPassword(currentPassword, storedHash)) {
        return fail(400, 'WRONG_PASSWORD');
      }
      await prisma.$queryRaw<{ updated: boolean }[]>`
        SELECT sanad_auth_change_password(${user.id}::text, ${hashPassword(newPassword)}::text) AS updated`;
    }

    const data: Record<string, unknown> = {};
    if (name) data.name = name;
    if (phone !== undefined) data.phone = phone;
    if (locale) data.locale = locale;
    if (Object.keys(data).length > 0) {
      await prisma.user.update({ where: { id: user.id }, data, select: { id: true, name: true, locale: true } });
    }
    const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, name: true, locale: true } });
    return ok({ id: fresh?.id ?? user.id, name: fresh?.name ?? name, locale: fresh?.locale ?? locale });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

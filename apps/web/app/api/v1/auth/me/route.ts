import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUser, requirePermission } from '@/lib/auth/session';
import { hashPassword, verifyPassword } from '@/lib/security/passwords';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { permissionsFor } from '@/lib/security/permissions';

export async function GET() {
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

export async function PATCH(req: NextRequest) {
  try {
    const user = await requirePermission('profile.manage');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { name, phone, locale, currentPassword, newPassword } = parsed.data;

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser) return fail(404, 'USER_NOT_FOUND');

    const data: Record<string, unknown> = {};
    if (name) data.name = name;
    if (phone !== undefined) data.phone = phone;
    if (locale) data.locale = locale;
    if (newPassword) {
      if (!currentPassword || !verifyPassword(currentPassword, dbUser.passwordHash)) {
        return fail(400, 'WRONG_PASSWORD');
      }
      data.passwordHash = hashPassword(newPassword);
    }
    const updated = await prisma.user.update({ where: { id: user.id }, data });
    return ok({ id: updated.id, name: updated.name, locale: updated.locale });
  } catch (e) {
    return handleApiError(e);
  }
}

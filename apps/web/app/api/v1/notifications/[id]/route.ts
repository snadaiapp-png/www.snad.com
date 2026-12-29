import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

async function PATCH_impl(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('notifications.view');
    const { id } = await ctx.params;
    const existing = await prisma.notification.findFirst({ where: { id, tenantId: user.tenantId! } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const updated = await prisma.notification.update({ where: { id }, data: { read: true } });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

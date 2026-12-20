import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(_req: NextRequest, ctx: Ctx) {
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

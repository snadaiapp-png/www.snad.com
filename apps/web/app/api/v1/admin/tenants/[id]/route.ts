import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({ action: z.enum(['suspend', 'activate']) });

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await requirePermission('admin.platform');
    const { id } = await ctx.params;
    const tenant = await prisma.tenant.findUnique({ where: { id } });
    if (!tenant) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { action } = parsed.data;

    const updated = await prisma.tenant.update({ where: { id }, data: { status: action === 'suspend' ? 'SUSPENDED' : 'ACTIVE' } });
    if (action === 'suspend') {
      // Kill all tenant sessions immediately (tenant isolation control)
      const members = await prisma.user.findMany({ where: { tenantId: id }, select: { id: true } });
      await prisma.session.deleteMany({ where: { userId: { in: members.map((m) => m.id) } } });
    }
    await audit({ tenantId: null, userId: admin.id, action: 'SECURITY', entity: 'Tenant', entityId: id, meta: { slug: tenant.slug, status: updated.status }, ip: clientIp(req) });
    return ok({ id: updated.id, status: updated.status });
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

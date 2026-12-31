import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(['suspend', 'activate']),
});

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('users.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    if (id === user.id) return fail(409, 'CANNOT_MODIFY_SELF');
    const target = await prisma.user.findFirst({ where: { id, tenantId }, select: { id: true, status: true, role: true, name: true, email: true } });
    if (!target) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { action } = parsed.data;

    // Guard: never leave a tenant without an active OWNER
    if (action === 'suspend' && target.role === 'OWNER') {
      const otherOwners = await prisma.user.count({ where: { tenantId, role: 'OWNER', status: 'ACTIVE', id: { not: id } } });
      if (otherOwners === 0) return fail(409, 'LAST_OWNER');
    }

    const status = action === 'suspend' ? 'SUSPENDED' : 'ACTIVE';
    const updated = await prisma.user.update({ where: { id }, data: { status }, select: { id: true, status: true } });
    // Terminate sessions of suspended users (security)
    if (action === 'suspend') {
      // sessions are revoked through the SECURITY DEFINER plane (sanad_app has no
      // direct DELETE grant on Session — ORDER 16D-R identity plane)
      await prisma.$queryRaw<{ revoked: number }[]>`
        SELECT sanad_auth_session_revoke_all(${id}::text) AS revoked`;
    }
    await audit({ tenantId, userId: user.id, action: 'SECURITY', entity: 'User', entityId: id, meta: { email: target.email, status }, ip: clientIp(req) });
    return ok({ id: updated.id, status: updated.status, sessionsCleared: action === 'suspend' });
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

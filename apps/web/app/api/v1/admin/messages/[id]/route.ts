import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({ status: z.enum(['NEW', 'READ']) });

// Mark a website message as read / unread (platform admin only).
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await requirePermission('admin.platform');
    const { id } = await ctx.params;
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const existing = await prisma.message.findUnique({ where: { id } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const updated = await prisma.message.update({ where: { id }, data: { status: parsed.data.status } });
    await audit({
      tenantId: null, userId: admin.id, action: 'STATUS_CHANGE', entity: 'Message', entityId: id,
      meta: { status: updated.status }, ip: clientIp(req),
    });
    return ok({ id: updated.id, status: updated.status });
  } catch (e) {
    return handleApiError(e);
  }
}

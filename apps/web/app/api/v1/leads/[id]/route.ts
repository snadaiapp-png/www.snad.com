import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  email: z.string().email().max(190).optional().or(z.literal('')),
  phone: z.string().max(30).optional().or(z.literal('')),
  source: z.enum(['WEBSITE', 'REFERRAL', 'CAMPAIGN', 'WALK_IN', 'MARKETPLACE']).optional(),
  status: z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST']).optional(),
  notes: z.string().max(1000).optional().or(z.literal('')),
});

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('leads.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const existing = await prisma.lead.findFirst({ where: { id, tenantId } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const merged = {
      name: d.name ?? existing.name,
      email: d.email !== undefined ? (d.email || null) : existing.email,
      phone: d.phone !== undefined ? (d.phone || null) : existing.phone,
      source: d.source ?? existing.source,
      status: d.status ?? existing.status,
      lastTouch: new Date(),
      createdAt: existing.createdAt,
    };
    const { scoreLead } = await import('@/lib/ai/scoring');
    const score = scoreLead(merged);

    const updated = await prisma.lead.update({
      where: { id },
      data: {
        ...(d.name ? { name: d.name } : {}),
        ...(d.email !== undefined ? { email: d.email || null } : {}),
        ...(d.phone !== undefined ? { phone: d.phone || null } : {}),
        ...(d.source ? { source: d.source } : {}),
        ...(d.status ? { status: d.status } : {}),
        ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
        lastTouch: new Date(),
        score,
      },
    });
    await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'Lead', entityId: id, meta: { fields: Object.keys(d), score }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('leads.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const existing = await prisma.lead.findFirst({
      where: { id, tenantId },
      include: { _count: { select: { opportunities: true, quotations: true } } },
    });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (existing._count.opportunities + existing._count.quotations > 0) return fail(409, 'HAS_RECORDS');
    await prisma.lead.delete({ where: { id } });
    await audit({ tenantId, userId: user.id, action: 'DELETE', entity: 'Lead', entityId: id, meta: { name: existing.name }, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

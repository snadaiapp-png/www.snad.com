import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

async function GET_impl(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('customers.view');
    const { id } = await ctx.params;
    const customer = await prisma.customer.findFirst({
      where: { id, tenantId: user.tenantId! },
      select: {
        id: true, name: true, email: true, phone: true, city: true, status: true, notes: true, createdAt: true,
        orders: { orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, orderNo: true, status: true, total: true, createdAt: true } },
        tickets: { orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, ticketNo: true, subject: true, status: true } },
      },
    });
    if (!customer) return fail(404, 'NOT_FOUND');
    return ok(customer);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  email: z.string().email().max(190).optional().or(z.literal('')),
  phone: z.string().max(30).optional().or(z.literal('')),
  city: z.string().max(60).optional().or(z.literal('')),
  status: z.enum(['ACTIVE', 'VIP', 'INACTIVE']).optional(),
  notes: z.string().max(1000).optional().or(z.literal('')),
});

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('customers.manage');
    const { id } = await ctx.params;
    const existing = await prisma.customer.findFirst({ where: { id, tenantId: user.tenantId! } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const updated = await prisma.customer.update({
      where: { id },
      data: {
        ...(d.name ? { name: d.name } : {}),
        ...(d.email !== undefined ? { email: d.email || null } : {}),
        ...(d.phone !== undefined ? { phone: d.phone || null } : {}),
        ...(d.city !== undefined ? { city: d.city || null } : {}),
        ...(d.status ? { status: d.status } : {}),
        ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
      },
    });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'UPDATE', entity: 'Customer', entityId: id, meta: { fields: Object.keys(d) }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('customers.manage');
    const { id } = await ctx.params;
    const existing = await prisma.customer.findFirst({
      where: { id, tenantId: user.tenantId! },
      include: { _count: { select: { orders: true, tickets: true, invoices: true, quotations: true } } },
    });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (existing._count.orders + existing._count.tickets + existing._count.invoices + existing._count.quotations > 0) {
      return fail(409, 'HAS_RECORDS');
    }
    await prisma.customer.delete({ where: { id } });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'DELETE', entity: 'Customer', entityId: id, meta: { name: existing.name }, ip: clientIp(req) });
    return ok({ deleted: true });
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

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

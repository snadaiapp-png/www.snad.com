import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Customers 360 (§29) — store-scoped customer records with orders/quotes/tickets.
async function GET_impl(req: NextRequest) {
  try {
    const session = await requirePermission('store.read');
    const tenantId = await resolveStoreTenantId(session, new URL(req.url));
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const { skip, take, page, pageSize } = paginationParams(url, 20);
    const where = { tenantId, ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } }, { phone: { contains: q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      prisma.customer.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        include: {
          _count: { select: { orders: true, quotations: true, tickets: true, invoices: true } },
          orders: { orderBy: { createdAt: 'desc' }, take: 3, select: { orderNo: true, status: true, total: true, createdAt: true } },
        },
      }),
      prisma.customer.count({ where }),
    ]);
    return ok({ items, total, page, pageSize });
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['ACTIVE', 'VIP', 'INACTIVE']),
  notes: z.string().max(500).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('order.read');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const tenantId = await resolveStoreTenantId(user);
    const { id, ...fields } = parsed.data;
    const customer = await prisma.customer.findFirst({ where: { id, tenantId } });
    if (!customer) return fail(404, 'NOT_FOUND');
    const updated = await prisma.customer.update({ where: { id }, data: fields });
    await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'Customer', entityId: id, meta: { oldValue: { status: customer.status }, newValue: fields }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

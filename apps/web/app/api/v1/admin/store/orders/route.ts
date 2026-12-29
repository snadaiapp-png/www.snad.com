import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { deliveryTimerPayload } from '@/lib/commerce/orders';

// Orders (Admin → Store → Orders): list + detail + workflow + delivery timer.
async function GET_impl(req: NextRequest) {
  try {
    const user = await requirePermission('order.read');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const url = new URL(req.url);
    const status = url.searchParams.get('status') ?? '';
    const q = url.searchParams.get('q')?.trim() ?? '';
    const { skip, take, page, pageSize } = paginationParams(url, 20);
    const where = {
      tenantId,
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ orderNo: { contains: q, mode: 'insensitive' as const } }, { contactName: { contains: q, mode: 'insensitive' as const } }, { contactPhone: { contains: q, mode: 'insensitive' as const } }] } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.order.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        include: { customer: { select: { id: true, name: true } }, _count: { select: { items: true } } },
      }),
      prisma.order.count({ where }),
    ]);
    return ok({ items: items.map((o) => ({ ...o, timer: deliveryTimerPayload(o) })), total, page, pageSize });
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  id: z.string().min(1),
  action: z.enum(['status', 'start_execution', 'update_estimate', 'mark_delivered', 'internal_notes']),
  status: z.enum(['NEW', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED']).optional(),
  promisedHours: z.number().min(0.5).max(24 * 60).optional(),
  reason: z.string().max(300).optional(),
  internalNotes: z.string().max(1000).optional(),
}).refine((d) => d.action !== 'status' || d.status != null, 'STATUS_REQUIRED')
  .refine((d) => d.action !== 'start_execution' || d.promisedHours != null, 'PROMISED_HOURS_REQUIRED')
  .refine((d) => d.action !== 'update_estimate' || d.promisedHours != null, 'PROMISED_HOURS_REQUIRED');

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('order.update');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, action, status, promisedHours, reason, internalNotes } = parsed.data;
    const tenantId = await resolveStoreTenantId(user);
    const order = await prisma.order.findFirst({ where: { id, tenantId } });
    if (!order) return fail(404, 'NOT_FOUND');

    if (action === 'status') {
      const updated = await prisma.order.update({ where: { id }, data: { status: status! } });
      await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Order', entityId: id, meta: { orderNo: order.orderNo, oldValue: { status: order.status }, newValue: { status } }, ip: clientIp(req) });
      return ok(updated);
    }
    if (action === 'internal_notes') {
      const updated = await prisma.order.update({ where: { id }, data: { internalNotes: internalNotes?.slice(0, 1000) } });
      await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'Order', entityId: id, meta: { field: 'internalNotes' }, ip: clientIp(req) });
      return ok(updated);
    }
    if (action === 'start_execution') {
      const now = new Date();
      if (!['CONFIRMED', 'NEW'].includes(order.status)) return fail(422, 'INVALID_STATE', { status: order.status });
      const target = new Date(now.getTime() + promisedHours! * 3600000);
      const updated = await prisma.order.update({ where: { id }, data: { executionStartedAt: now, promisedDurationHours: promisedHours, targetDeliveryAt: target, deliveryStatus: 'IN_EXECUTION' } });
      await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'OrderDeliveryTimer', entityId: id, meta: { orderNo: order.orderNo, oldValue: { executionStartedAt: order.executionStartedAt, promisedDurationHours: order.promisedDurationHours, targetDeliveryAt: order.targetDeliveryAt, deliveryStatus: order.deliveryStatus }, newValue: { executionStartedAt: now, promisedDurationHours: promisedHours, targetDeliveryAt: target, deliveryStatus: 'IN_EXECUTION' } }, ip: clientIp(req) });
      return ok({ order: { ...updated, timer: deliveryTimerPayload(updated) } });
    }
    if (action === 'update_estimate') {
      if (!order.executionStartedAt) return fail(422, 'EXECUTION_NOT_STARTED');
      const target = new Date(order.executionStartedAt.getTime() + promisedHours! * 3600000);
      const updated = await prisma.order.update({ where: { id }, data: { promisedDurationHours: promisedHours, targetDeliveryAt: target } });
      await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'OrderDeliveryEstimate', entityId: id, meta: { orderNo: order.orderNo, oldValue: { promisedDurationHours: order.promisedDurationHours, targetDeliveryAt: order.targetDeliveryAt }, newValue: { promisedDurationHours: promisedHours, targetDeliveryAt: target, reason: reason ?? '' } }, ip: clientIp(req) });
      return ok({ order: { ...updated, timer: deliveryTimerPayload(updated) } });
    }
    // mark_delivered — explicit human workflow decision ONLY (never automatic)
    const updated = await prisma.order.update({ where: { id }, data: { status: 'DELIVERED', deliveryStatus: 'DELIVERED' } });
    await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Order', entityId: id, meta: { orderNo: order.orderNo, oldValue: { status: order.status, deliveryStatus: order.deliveryStatus }, newValue: { status: 'DELIVERED', deliveryStatus: 'DELIVERED' } }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

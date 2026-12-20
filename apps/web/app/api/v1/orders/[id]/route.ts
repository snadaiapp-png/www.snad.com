import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('orders.view');
    const { id } = await ctx.params;
    const order = await prisma.order.findFirst({
      where: { id, tenantId: user.tenantId! },
      select: {
        id: true, orderNo: true, status: true, channel: true, paymentMethod: true,
        subtotal: true, tax: true, total: true, note: true, createdAt: true,
        customer: { select: { id: true, name: true, email: true, phone: true, city: true } },
        items: { select: { id: true, qty: true, unitPrice: true, product: { select: { id: true, sku: true, nameAr: true, nameEn: true } } } },
        invoices: { select: { id: true, invoiceNo: true, status: true, total: true } },
      },
    });
    if (!order) return fail(404, 'NOT_FOUND');
    return ok(order);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({ action: z.enum(['confirm', 'ship', 'deliver', 'cancel']) });

const TRANSITIONS: Record<string, { from: string[]; to: string }> = {
  confirm: { from: ['NEW'], to: 'CONFIRMED' },
  ship: { from: ['CONFIRMED'], to: 'SHIPPED' },
  deliver: { from: ['SHIPPED'], to: 'DELIVERED' },
  cancel: { from: ['NEW', 'CONFIRMED'], to: 'CANCELLED' },
};

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('orders.manage');
    const { id } = await ctx.params;
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { action } = parsed.data;

    const order = await prisma.order.findFirst({ where: { id, tenantId: user.tenantId! } });
    if (!order) return fail(404, 'NOT_FOUND');
    const rule = TRANSITIONS[action];
    if (!rule.from.includes(order.status)) return fail(409, 'INVALID_TRANSITION', { from: order.status, action });

    const updated = await prisma.order.update({ where: { id }, data: { status: rule.to } });

    // Restock on cancellation
    if (action === 'cancel') {
      const items = await prisma.orderItem.findMany({ where: { orderId: id } });
      for (const it of items) {
        await prisma.product.update({ where: { id: it.productId }, data: { stock: { increment: it.qty } } });
      }
    }

    await prisma.notification.create({
      data: {
        tenantId: user.tenantId!, type: 'ORDER',
        titleAr: `تحديث حالة الطلب ${order.orderNo}`, titleEn: `Order ${order.orderNo} status updated`,
        bodyAr: `أصبحت الحالة: ${rule.to}`, bodyEn: `Status is now: ${rule.to}`,
        link: '/orders',
      },
    });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Order', entityId: id, meta: { orderNo: order.orderNo, from: order.status, to: rule.to }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

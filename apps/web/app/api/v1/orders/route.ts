import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { nextDocNumber } from '@/lib/numbering';
import { calcTotals } from '@/lib/format';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('orders.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const status = url.searchParams.get('status') ?? '';
    const channel = url.searchParams.get('channel') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url);
    const where = {
      tenantId,
      ...(q ? { OR: [{ orderNo: { contains: q, mode: 'insensitive' as const } }, { customer: { name: { contains: q, mode: 'insensitive' as const } } }] } : {}),
      ...(status ? { status } : {}),
      ...(channel ? { channel } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.order.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: {
          id: true, orderNo: true, status: true, channel: true, paymentMethod: true,
          subtotal: true, tax: true, total: true, createdAt: true,
          customer: { select: { id: true, name: true } },
          _count: { select: { items: true } },
        },
      }),
      prisma.order.count({ where }),
    ]);
    return ok({ items: rows, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

// Direct-sales order (CRM channel) created by staff
const itemSchema = z.object({ productId: z.string().min(1), qty: z.number().int().positive().max(10000) });
const createSchema = z.object({
  customerId: z.string().min(1),
  items: z.array(itemSchema).min(1).max(50),
  paymentMethod: z.enum(['COD', 'BANK_TRANSFER']).default('COD'),
  note: z.string().max(500).optional().or(z.literal('')),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('orders.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const customer = await prisma.customer.findFirst({ where: { id: d.customerId, tenantId } });
    if (!customer) return fail(404, 'CUSTOMER_NOT_FOUND');

    const products = await prisma.product.findMany({
      where: { tenantId, id: { in: d.items.map((i) => i.productId) }, status: 'ACTIVE' },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    for (const it of d.items) {
      const p = byId.get(it.productId);
      if (!p) return fail(422, 'PRODUCT_NOT_FOUND');
      if (p.stock < it.qty) return fail(422, 'STOCK_INSUFFICIENT', { sku: p.sku, available: p.stock });
    }

    const subtotal = d.items.reduce((s, it) => s + (byId.get(it.productId)!.price * it.qty), 0);
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    const totals = calcTotals(subtotal, tenant?.taxRate ?? 0.15);
    const orderNo = await nextDocNumber(tenantId, 'order');

    const order = await prisma.order.create({
      data: {
        tenantId, customerId: d.customerId, orderNo, status: 'CONFIRMED', channel: 'CRM',
        paymentMethod: d.paymentMethod, note: d.note || null,
        subtotal: totals.subtotal, tax: totals.tax, total: totals.total,
        items: { create: d.items.map((it) => ({ productId: it.productId, qty: it.qty, unitPrice: byId.get(it.productId)!.price })) },
      },
      include: { items: true },
    });

    // Decrement stock atomically
    for (const it of d.items) {
      await prisma.product.update({ where: { id: it.productId }, data: { stock: { decrement: it.qty } } });
    }

    await prisma.notification.create({
      data: {
        tenantId, type: 'ORDER',
        titleAr: `طلب مبيعات جديد ${orderNo}`, titleEn: `New sales order ${orderNo}`,
        bodyAr: `أنشأ ${user.name} طلبًا للعميل ${customer.name} بقيمة ${totals.total}`, bodyEn: `${user.name} created an order for ${customer.name} worth ${totals.total}`,
        link: '/orders',
      },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Order', entityId: order.id, meta: { orderNo, total: totals.total, channel: 'CRM' }, ip: clientIp(req) });
    return ok(order, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

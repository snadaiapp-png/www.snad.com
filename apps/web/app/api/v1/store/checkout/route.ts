import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { getCartKey } from '@/lib/store/cart';
import { nextDocNumber } from '@/lib/numbering';
import { calcTotals } from '@/lib/format';
import { clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Storefront checkout — PAYMENTS=OFF: COD or bank transfer only, no card processing.
const schema = z.object({
  slug: z.string().min(1),
  customerId: z.string().optional().or(z.literal('')),
  newCustomer: z.object({
    name: z.string().min(2).max(120),
    phone: z.string().min(7).max(30),
    city: z.string().min(2).max(60),
    email: z.string().email().max(190).optional().or(z.literal('')),
  }).optional(),
  paymentMethod: z.enum(['COD', 'BANK_TRANSFER']).default('COD'),
  note: z.string().max(500).optional().or(z.literal('')),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const tenant = await prisma.tenant.findUnique({ where: { slug: d.slug } });
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.storefrontEnabled) return fail(404, 'STORE_NOT_AVAILABLE');
    const tenantId = tenant.id;

    // Resolve customer: existing id (validated against tenant) or create from form
    let customerId: string;
    if (d.customerId) {
      const cust = await prisma.customer.findFirst({ where: { id: d.customerId, tenantId } });
      if (!cust) return fail(404, 'CUSTOMER_NOT_FOUND');
      customerId = cust.id;
    } else if (d.newCustomer) {
      const cust = await prisma.customer.create({
        data: { tenantId, name: d.newCustomer.name, phone: d.newCustomer.phone, city: d.newCustomer.city, email: d.newCustomer.email || null, status: 'ACTIVE' },
      });
      customerId = cust.id;
    } else {
      return fail(422, 'CUSTOMER_REQUIRED');
    }

    const cartKey = await getCartKey(d.slug);
    const items = await prisma.cartItem.findMany({
      where: { cartKey },
      include: { product: { select: { id: true, price: true, stock: true, status: true } } },
    });
    const valid = items.filter((i) => i.product.status === 'ACTIVE' && i.product.stock >= i.qty);
    if (valid.length === 0) return fail(422, 'EMPTY_OR_INVALID_CART');

    const subtotal = valid.reduce((s, i) => s + i.product.price * i.qty, 0);
    const totals = calcTotals(subtotal, tenant.taxRate);
    const orderNo = await nextDocNumber(tenantId, 'order');

    const order = await prisma.order.create({
      data: {
        tenantId, customerId, orderNo, status: 'NEW', channel: 'STORE',
        paymentMethod: d.paymentMethod, note: d.note || null,
        subtotal: totals.subtotal, tax: totals.tax, total: totals.total,
        items: { create: valid.map((i) => ({ productId: i.productId, qty: i.qty, unitPrice: i.product.price })) },
      },
    });
    for (const i of valid) {
      await prisma.product.update({ where: { id: i.productId }, data: { stock: { decrement: i.qty } } });
    }
    await prisma.cartItem.deleteMany({ where: { cartKey } });

    await prisma.notification.create({
      data: {
        tenantId, type: 'ORDER',
        titleAr: `طلب جديد من المتجر ${orderNo}`, titleEn: `New storefront order ${orderNo}`,
        bodyAr: `طلب متجر جديد بقيمة ${totals.total} ر.س`, bodyEn: `New storefront order worth ${totals.total} SAR`,
        link: '/orders',
      },
    });
    await audit({ tenantId, userId: null, action: 'CREATE', entity: 'Order', entityId: order.id, meta: { orderNo, channel: 'STORE', paymentMethod: d.paymentMethod, paymentsMode: 'OFF' }, ip: clientIp(req) });

    return ok({ orderNo, total: totals.total, currency: tenant.currency, paymentMethod: d.paymentMethod }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { getCartKey } from '@/lib/store/cart';
import { createOrderFromCart, CheckoutError, deliveryTimerPayload } from '@/lib/commerce/orders';
import { track, getTrackKey } from '@/lib/commerce/tracking';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/auth/session';

// Storefront checkout — PAYMENTS=OFF. Totals/shipping/coupon/payment-method are
// ALL recomputed and re-validated server-side; the browser can only choose.
const schema = z.object({
  slug: z.string().min(1),
  customer: z.object({
    name: z.string().min(2).max(120),
    phone: z.string().min(7).max(30),
    email: z.string().email().max(190).optional().or(z.literal('')),
    city: z.string().min(2).max(60),
    country: z.string().length(2),
    address: z.string().max(300).optional().or(z.literal('')),
  }),
  shippingMethodId: z.string().min(1),
  deliveryOptionId: z.string().optional().nullable(),
  paymentMethod: z.enum(['COD', 'BANK_TRANSFER', 'INVOICE']),
  notes: z.string().max(500).optional().or(z.literal('')),
  termsAccepted: z.literal(true),
  displayCurrency: z.string().length(3).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const tenant = await prisma.tenant.findUnique({ where: { slug: d.slug } });
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.storefrontEnabled) return fail(404, 'STORE_NOT_AVAILABLE');

    const sessionKey = await getTrackKey();
    await track(tenant.id, 'checkout_started', { sessionKey });

    // Resolve/create the customer record (tenant-scoped)
    let customerId: string | null = null;
    if (d.customer.email) {
      const existing = await prisma.customer.findFirst({ where: { tenantId: tenant.id, OR: [{ email: d.customer.email }, { phone: d.customer.phone }] } });
      if (existing) customerId = existing.id;
    }
    if (!customerId) {
      const created = await prisma.customer.create({
        data: { tenantId: tenant.id, name: d.customer.name, email: d.customer.email || null, phone: d.customer.phone, city: d.customer.city, status: 'ACTIVE' },
      });
      customerId = created.id;
    }

    const cartKey = await getCartKey(d.slug);
    try {
      const result = await createOrderFromCart({
        tenantId: tenant.id, cartKey, customerId,
        customer: { name: d.customer.name, phone: d.customer.phone, email: d.customer.email || undefined, city: d.customer.city, country: d.customer.country, address: d.customer.address || undefined },
        shippingMethodId: d.shippingMethodId,
        deliveryOptionId: d.deliveryOptionId || null,
        paymentMethod: d.paymentMethod,
        notes: d.notes || undefined,
        termsAccepted: true,
        displayCurrency: d.displayCurrency,
      });
      await prisma.cart.updateMany({ where: { cartKey }, data: { status: 'CONVERTED' } });
      await track(tenant.id, 'order_created', { sessionKey, meta: { orderNo: result.order.orderNo } });
      await prisma.notification.create({
        data: {
          tenantId: tenant.id, type: 'ORDER',
          titleAr: `طلب جديد من المتجر ${result.order.orderNo}`, titleEn: `New storefront order ${result.order.orderNo}`,
          bodyAr: `إجمالي ${result.totals.total} ر.س — ${d.paymentMethod} (بدون دفع إلكتروني)`, bodyEn: `Total ${result.totals.total} SAR — ${d.paymentMethod} (no online payment)`,
          link: '/orders',
        },
      });
      await audit({ tenantId: tenant.id, userId: null, action: 'CREATE', entity: 'Order', entityId: result.order.id, meta: { orderNo: result.order.orderNo, paymentsMode: 'OFF', paymentMethod: d.paymentMethod, serverRecalculated: true }, ip: clientIp(req) });
      return ok({
        orderNo: result.order.orderNo,
        totals: result.totals,
        currency: 'SAR',
        displayCurrency: d.displayCurrency ?? 'SAR',
        paymentMethod: d.paymentMethod,
        paymentStatus: 'AWAITING_OFFLINE',
        paymentsMode: 'OFF',
        shipping: result.shipping,
        delivery: result.delivery,
        estimate: result.estimate,
        timer: deliveryTimerPayload(result.order),
        termsVersion: result.order.termsVersion,
      }, 201);
    } catch (err) {
      if (err instanceof CheckoutError) {
        const statusMap: Record<string, number> = {
          PAYMENTS_DISABLED: 403, PAYMENTS_MODE_UNEXPECTED: 403, TERMS_NOT_ACCEPTED: 422,
          EMPTY_OR_INVALID_CART: 422, STOCK_INSUFFICIENT: 422, PRODUCT_UNAVAILABLE: 422,
          SHIPPING_METHOD_INVALID: 422, DELIVERY_OPTION_INVALID: 422, ORDER_NOT_FOUND: 404,
        };
        return fail(statusMap[err.code] ?? 422, err.code, err.details);
      }
      throw err;
    }
  } catch (e) {
    return handleApiError(e);
  }
}

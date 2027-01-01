import { quotesOnly } from '@/lib/commerce/store-mode';
import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { getCartKey } from '@/lib/store/cart';
import { createOrderFromCart, CheckoutError, deliveryTimerPayload } from '@/lib/commerce/orders';
import { checkoutSchema } from '@/lib/commerce/checkout-schema';
import { track, getTrackKey } from '@/lib/commerce/tracking';
import { audit } from '@/lib/audit';
import { clientIp, storeTenantBySlug } from '@/lib/auth/session';

// Storefront checkout — PAYMENTS=OFF. Totals/shipping/coupon/payment-method are
// ALL recomputed and re-validated server-side; the browser can only choose.
const schema = checkoutSchema;

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const tenant = await storeTenantBySlug(d.slug);
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.storefrontEnabled) return fail(404, 'STORE_NOT_AVAILABLE');

    const sessionKey = await getTrackKey();
    await track(tenant.id, 'checkout_started', { sessionKey });

    // Resolve/create the customer record (16D-R: SECURITY DEFINER find-or-
    // create bounded to the DB-validated storefront tenant — the slug plane
    // holds no direct Customer DML).
    const customerRows = await prisma.$queryRaw<{ payload: string | null }[]>`
      SELECT sanad_store_customer_find_or_create(
        ${d.slug}::text, ${d.customer.name}::text,
        ${d.customer.email || null}::text, ${d.customer.phone || null}::text,
        ${d.customer.city || null}::text) AS payload`;
    const customerId = customerRows[0]?.payload ?? null;
    if (!customerId) return fail(404, 'STORE_NOT_AVAILABLE');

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

export function POST(...args: Parameters<typeof POST_impl>) {
  if (quotesOnly()) return Promise.resolve(fail(403, 'RFQ_ONLY'));
  return withRequestScope(() => POST_impl(...args));
}

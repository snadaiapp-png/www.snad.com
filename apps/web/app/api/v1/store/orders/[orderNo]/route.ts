import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { deliveryTimerPayload } from '@/lib/commerce/orders';

// Public order status + delivery timer. Guard: orderNo + matching contact phone
// (last 4 digits) — the timer source of truth is the server, never the browser.
async function GET_impl(req: NextRequest, { params }: { params: Promise<{ orderNo: string }> }) {
  try {
    const { orderNo } = await params;
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const phoneTail = url.searchParams.get('phone') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const order = await prisma.order.findFirst({
      where: { tenantId: tenant.id, orderNo },
      include: { items: { include: { product: { select: { slug: true, images: { take: 1, orderBy: { position: 'asc' } } } } } } },
    });
    if (!order) return fail(404, 'ORDER_NOT_FOUND');
    if (!phoneTail || !order.contactPhone?.endsWith(phoneTail.trim().slice(-4))) {
      return fail(403, 'VERIFICATION_REQUIRED');
    }
    return ok({
      orderNo: order.orderNo,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      paymentsMode: order.paymentsMode,
      currency: order.currency,
      displayCurrency: order.displayCurrency,
      exchangeRate: order.exchangeRate,
      subtotal: order.subtotal, discount: order.discount, shippingCost: order.shippingCost,
      trainingCost: order.trainingCost, tax: order.tax, total: order.total,
      shippingName: order.shippingName, deliveryName: order.deliveryName, deliveryType: order.deliveryType,
      estimate: order.deliveryEarliest && order.deliveryLatest
        ? { earliest: order.deliveryEarliest.toISOString(), latest: order.deliveryLatest.toISOString(), guaranteed: false }
        : null,
      customerNotes: order.customerNotes,
      termsVersion: order.termsVersion,
      timer: deliveryTimerPayload(order),
      items: order.items.map((i) => ({
        nameAr: i.nameAr, nameEn: i.nameEn, sku: i.sku, qty: i.qty, unitPrice: i.unitPrice,
        trainingName: i.trainingName, trainingPrice: i.trainingPrice,
        image: i.product?.images?.[0]?.url ?? null, slug: i.product?.slug ?? null,
      })),
      serverTime: new Date().toISOString(),
    });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

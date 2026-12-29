import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { shippingOptionsFor, deliveryOptionsFor, estimateWindow } from '@/lib/commerce/shipping-engine';
import { resolveProductPrice } from '@/lib/commerce/pricing-engine';

// Pre-checkout quote of shipping + delivery options for the current cart and
// destination. All costs recomputed server-side from the cart's real content.
async function GET_impl(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const country = (url.searchParams.get('country') ?? 'SA').toUpperCase();
    const city = url.searchParams.get('city') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = url.searchParams.get('cartKey') ?? '';
    let weightKg = 0; let subtotal = 0; let digitalOnly = true;
    if (cartKey) {
      const rows = await prisma.cartItem.findMany({ where: { cartKey }, include: { product: true } });
      for (const r of rows) {
        if (r.product.status !== 'ACTIVE') continue;
        const price = await resolveProductPrice(r.product);
        subtotal += price.effectivePrice * r.qty;
        weightKg += r.product.weightKg * r.qty;
        if (r.product.productType === 'HARDWARE') digitalOnly = false;
      }
    }
    const [shipping, delivery] = await Promise.all([
      shippingOptionsFor(tenant.id, country, weightKg, subtotal),
      deliveryOptionsFor(tenant.id, country, digitalOnly),
    ]);
    return ok({
      country, city, weightKg: Math.round(weightKg * 100) / 100, subtotalSAR: Math.round(subtotal * 100) / 100,
      shipping: shipping.map((s) => ({ ...s, estimate: estimateWindow(s.etaMinDays, s.etaMaxDays) })),
      delivery,
      estimatesAreGuaranteed: false,
    });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

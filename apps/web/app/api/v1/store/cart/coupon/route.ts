import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { getCartKey } from '@/lib/store/cart';
import { evaluateCoupon, resolveProductPrice } from '@/lib/commerce/pricing-engine';
import { track, getTrackKey } from '@/lib/commerce/tracking';

// Coupon apply/remove — validation happens ONLY here (server), never in the browser.
const schema = z.object({
  slug: z.string().min(1),
  code: z.string().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/, 'INVALID_CODE'),
});

async function cartSubtotal(cartKey: string, tenantId: string): Promise<number> {
  const rows = await prisma.cartItem.findMany({ where: { cartKey }, include: { product: true } });
  let subtotal = 0;
  for (const r of rows) {
    if (r.product.status !== 'ACTIVE') continue;
    const price = await resolveProductPrice(r.product);
    subtotal += price.effectivePrice * r.qty;
  }
  return subtotal;
}

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const { slug, code } = parsed.data;
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    const subtotal = await cartSubtotal(cartKey, tenant.id);
    if (subtotal <= 0) return fail(422, 'EMPTY_CART');
    const result = await evaluateCoupon(tenant.id, code, subtotal);
    if (!result.ok) {
      const codes: Record<string, number> = {
        COUPON_NOT_FOUND: 404, COUPON_EXPIRED: 410, COUPON_NOT_STARTED: 422,
        COUPON_PAUSED: 423, COUPON_MIN_ORDER: 422, COUPON_USAGE_LIMIT: 429,
      };
      return fail(codes[result.reason] ?? 422, result.reason);
    }
    const cart = await prisma.cart.findUnique({ where: { cartKey } });
    if (!cart) return fail(404, 'CART_NOT_FOUND');
    await prisma.cart.update({ where: { id: cart.id }, data: { couponCode: result.code, lastActivityAt: new Date() } });
    const sessionKey = await getTrackKey();
    await track(tenant.id, 'coupon_applied', { sessionKey, meta: { code: result.code } });
    return ok({ applied: true, code: result.code, type: result.type, value: result.value, discountSAR: result.discount });
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const slug = new URL(req.url).searchParams.get('slug') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant) return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    const cart = await prisma.cart.findUnique({ where: { cartKey } });
    if (cart) await prisma.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
    return ok({ removed: true });
  } catch (e) { return handleApiError(e); }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

/**
 * SNAD — Pricing Engine (server-authoritative).
 * The Product row (base price SAR) + published Offer rows are the ONLY price
 * sources. Every checkout/quote/order total is recomputed here server-side;
 * client-sent prices are always ignored (price-tampering defense).
 */
import { prisma } from '@/lib/db';

export type ActiveOffer = {
  id: string; nameAr: string; nameEn: string; descAr: string | null; descEn: string | null;
  type: 'PERCENT' | 'FIXED' | 'BUNDLE'; value: number; scopeType: string;
  startsAt: Date | null; endsAt: Date | null;
  termsAr: string | null; termsEn: string | null;
};

export type ResolvedPrice = {
  basePrice: number; // SAR settlement base
  effectivePrice: number; // SAR after best applied offer / admin offer price
  appliedOffer: ActiveOffer | null;
  savings: number; savingsPct: number;
  vatRate: number;
  currency: 'SAR';
};

export const round2 = (n: number) => Math.round(n * 100) / 100;

function inWindow(startsAt: Date | null, endsAt: Date | null, now: number): boolean {
  if (startsAt && startsAt.getTime() > now) return false;
  if (endsAt && endsAt.getTime() < now) return false;
  return true;
}

function offerPriceFor(o: ActiveOffer, base: number): number {
  if (o.type === 'PERCENT') return round2(Math.max(0, base * (1 - Math.min(100, Math.max(0, o.value)) / 100)));
  if (o.type === 'FIXED') return round2(Math.max(0, base - o.value));
  return Math.max(0, base - o.value); // defensive
}

/** Candidate offers for one product: scope ALL / PRODUCT / CATEGORY / COLLECTION, published + window + usage limit. */
export async function activeOffersForProduct(
  product: { id: string; tenantId: string; categoryId: string | null; price: number; offerPrice: number | null },
  now = Date.now(),
): Promise<ActiveOffer[]> {
  const rows = await prisma.offer.findMany({
    where: {
      tenantId: product.tenantId,
      status: 'PUBLISHED',
      OR: [
        { scopeType: 'ALL' },
        { scopeType: 'PRODUCT', productId: product.id },
        ...(product.categoryId ? [{ scopeType: 'CATEGORY', categoryId: product.categoryId }] : []),
        { scopeType: 'COLLECTION', collection: { items: { some: { productId: product.id } } } },
      ],
    },
  });
  return rows
    .filter((o) => inWindow(o.startsAt, o.endsAt, now))
    .filter((o) => o.usageLimit == null || o.usedCount < o.usageLimit)
    .map((o) => ({
      id: o.id, nameAr: o.nameAr, nameEn: o.nameEn, descAr: o.descAr, descEn: o.descEn,
      type: o.type as ActiveOffer['type'], value: o.value, scopeType: o.scopeType,
      startsAt: o.startsAt, endsAt: o.endsAt, termsAr: o.termsAr, termsEn: o.termsEn,
    }));
}

/**
 * Resolve the authoritative unit price for a product at `now`.
 * Candidates: admin-set product.offerPrice + every active offer; the LOWEST wins.
 * An expired offer NEVER contributes — the price falls back to base.
 */
export async function resolveProductPrice(
  product: { id: string; tenantId: string; categoryId: string | null; price: number; offerPrice: number | null; vatRate: number },
  now = Date.now(),
): Promise<ResolvedPrice & { offerEndsAt: string | null; serverTime: string }> {
  const base = Math.max(0, product.price);
  const offers = await activeOffersForProduct(product, now);
  let best = base;
  let applied: ActiveOffer | null = null;
  if (product.offerPrice != null && product.offerPrice >= 0 && product.offerPrice < best) {
    best = round2(product.offerPrice);
  }
  for (const o of offers) {
    const candidate = offerPriceFor(o, base);
    if (candidate < best) { best = candidate; applied = o; }
  }
  const savings = round2(base - best);
  return {
    basePrice: round2(base),
    effectivePrice: best,
    appliedOffer: savings > 0 ? applied : null,
    savings,
    savingsPct: base > 0 ? round2((savings / base) * 100) : 0,
    vatRate: Math.max(0, product.vatRate),
    currency: 'SAR',
    offerEndsAt: applied?.endsAt ? applied.endsAt.toISOString() : null,
    serverTime: new Date(now).toISOString(),
  };
}

/** Bulk resolve for catalog grids (avoids N+1: one offers query per catalog page). */
export async function resolveCatalogPrices(
  products: { id: string; tenantId: string; categoryId: string | null; price: number; offerPrice: number | null; vatRate: number }[],
  now = Date.now(),
): Promise<Map<string, { effectivePrice: number; basePrice: number; savings: number; savingsPct: number; offerEndsAt: string | null; offerNameAr: string | null; offerNameEn: string | null; serverTime: string }>> {
  const out = new Map<string, { effectivePrice: number; basePrice: number; savings: number; savingsPct: number; offerEndsAt: string | null; offerNameAr: string | null; offerNameEn: string | null; serverTime: string }>();
  const tenantIds = [...new Set(products.map((p) => p.tenantId))];
  const productIds = products.map((p) => p.id);
  if (productIds.length === 0) return out;

  const offers = await prisma.offer.findMany({
    where: { tenantId: { in: tenantIds }, status: 'PUBLISHED' },
    include: { collection: { select: { items: { select: { productId: true } } } } },
  });
  const valid = offers.filter((o) => inWindow(o.startsAt, o.endsAt, now) && (o.usageLimit == null || o.usedCount < o.usageLimit));
  const collectionMap = new Map<string, Set<string>>();
  for (const o of valid) {
    if (o.scopeType === 'COLLECTION' && o.collection) {
      collectionMap.set(o.id, new Set(o.collection.items.map((i) => i.productId)));
    }
  }
  const serverTime = new Date(now).toISOString();
  for (const p of products) {
    let best = Math.max(0, p.price);
    let offerEndsAt: string | null = null;
    let nameAr: string | null = null; let nameEn: string | null = null;
    if (p.offerPrice != null && p.offerPrice >= 0 && p.offerPrice < best) { best = round2(p.offerPrice); }
    for (const o of valid) {
      const inScope =
        o.tenantId === p.tenantId &&
        (o.scopeType === 'ALL' ||
          (o.scopeType === 'PRODUCT' && o.productId === p.id) ||
          (o.scopeType === 'CATEGORY' && o.categoryId != null && o.categoryId === p.categoryId) ||
          (o.scopeType === 'COLLECTION' && collectionMap.get(o.id)?.has(p.id)));
      if (!inScope) continue;
      const candidate = offerPriceFor(o as unknown as ActiveOffer, p.price);
      if (candidate < best) { best = candidate; offerEndsAt = o.endsAt ? o.endsAt.toISOString() : null; nameAr = o.nameAr; nameEn = o.nameEn; }
    }
    const base = round2(p.price);
    const savings = round2(base - best);
    out.set(p.id, { effectivePrice: best, basePrice: base, savings, savingsPct: base > 0 ? round2((savings / base) * 100) : 0, offerEndsAt, offerNameAr: nameAr, offerNameEn: nameEn, serverTime });
  }
  return out;
}

export type CouponEvaluation =
  | { ok: true; couponId: string; code: string; type: 'PERCENT' | 'FIXED'; value: number; discount: number }
  | { ok: false; reason: 'COUPON_NOT_FOUND' | 'COUPON_EXPIRED' | 'COUPON_NOT_STARTED' | 'COUPON_PAUSED' | 'COUPON_MIN_ORDER' | 'COUPON_USAGE_LIMIT' };

/** Server-side coupon validation — the browser never decides a discount. */
export async function evaluateCoupon(tenantId: string, code: string, subtotal: number, now = Date.now()): Promise<CouponEvaluation> {
  const c = await prisma.coupon.findUnique({ where: { tenantId_code: { tenantId, code: code.trim().toUpperCase() } } });
  if (!c || c.status === 'ARCHIVED') return { ok: false, reason: 'COUPON_NOT_FOUND' };
  if (c.status === 'PAUSED') return { ok: false, reason: 'COUPON_PAUSED' };
  if (c.startsAt && c.startsAt.getTime() > now) return { ok: false, reason: 'COUPON_NOT_STARTED' };
  if (c.endsAt && c.endsAt.getTime() < now) return { ok: false, reason: 'COUPON_EXPIRED' };
  if (c.usageLimit != null && c.usedCount >= c.usageLimit) return { ok: false, reason: 'COUPON_USAGE_LIMIT' };
  if (c.minOrderValue != null && subtotal < c.minOrderValue) return { ok: false, reason: 'COUPON_MIN_ORDER' };
  const discount = c.type === 'PERCENT'
    ? round2(subtotal * (Math.min(100, Math.max(0, c.value)) / 100))
    : round2(Math.min(c.value, subtotal));
  return { ok: true, couponId: c.id, code: c.code, type: c.type as 'PERCENT' | 'FIXED', value: c.value, discount };
}

export type CartLine = { unitPrice: number; qty: number; vatRate: number; trainingPrice?: number };

/**
 * Authoritative cart/order totals (SAR settlement).
 * VAT is computed per line after proportional coupon spread (KSA VAT model);
 * training is taxable, shipping is VAT-inclusive (documented policy).
 */
export function computeTotals(lines: CartLine[], discount: number, shippingCost: number) {
  const subtotal = round2(lines.reduce((s, l) => s + round2(Math.max(0, l.unitPrice) * Math.max(0, l.qty)), 0));
  const trainingCost = round2(lines.reduce((s, l) => s + round2(Math.max(0, l.trainingPrice ?? 0) * Math.max(0, l.qty)), 0));
  const cappedDiscount = round2(Math.min(Math.max(0, discount), subtotal));
  // Coupon spreads over the PRODUCTS subtotal only (training is never discounted)
  const spread = subtotal > 0 ? cappedDiscount / subtotal : 0;
  let vat = 0;
  for (const l of lines) {
    const productsNet = Math.max(0, l.unitPrice) * Math.max(0, l.qty) * (1 - spread);
    const training = Math.max(0, l.trainingPrice ?? 0) * Math.max(0, l.qty);
    vat += (productsNet + training) * Math.max(0, l.vatRate);
  }
  vat = round2(vat);
  const total = round2(subtotal - cappedDiscount + trainingCost + vat + Math.max(0, shippingCost));
  return { subtotal, trainingCost, discount: cappedDiscount, vat, shippingCost: round2(Math.max(0, shippingCost)), total };
}

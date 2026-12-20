/**
 * SNAD — Recommendations Engine (§7). Uses ONLY permitted, available data:
 * declared need, viewed products, cart, wishlist, previous orders, declared
 * budget, admin-curated relations and same-category fallback. No invented
 * reviews; no sensitive data; no discriminatory pricing.
 */
import { prisma } from '@/lib/db';
import { toCard, type StoreProductCard } from './search';
import { resolveCatalogPrices } from './pricing-engine';
import { normalizeArabic } from './search';

type Reason = 'BEST_MATCH' | 'SIMILAR' | 'COMPLEMENTARY' | 'FREQUENTLY_COMBINED' | 'RECOMMENDED_FOR_YOU' | 'BUDGET_MATCH';

export type Recommendation = { card: StoreProductCard; reason: Reason; score: number };

async function cardsFor(tenantId: string, products: { id: string; slug: string; sku: string; nameAr: string; nameEn: string; shortDescAr: string | null; shortDescEn: string | null; descriptionAr: string | null; descriptionEn: string | null; featuresAr: string; featuresEn: string; price: number; offerPrice: number | null; vatRate: number; tenantId: string; categoryId: string | null; stock: number; availability: string; productType: string; featured: boolean; quoteOnly: boolean; category: { nameAr: string; nameEn: string } | null; images: { url: string; isMain: boolean; position: number; alt: string }[]; reviews: { rating: number; verified: boolean }[] }[]) {
  const prices = await resolveCatalogPrices(products);
  return products.map((p) => ({ card: toCard(p, prices.get(p.id)!), product: p }));
}

/** Related/complementary for a product page. */
export async function recommendForProduct(tenantId: string, productId: string, limit = 4): Promise<Recommendation[]> {
  const rels = await prisma.productRelation.findMany({
    where: { productId, related: { tenantId, status: 'ACTIVE' } },
    include: { related: { include: { category: { select: { nameAr: true, nameEn: true } }, images: { orderBy: { position: 'asc' } }, reviews: { where: { status: 'PUBLISHED' }, select: { rating: true, verified: true } } } } },
    orderBy: { position: 'asc' },
  });
  const seen = new Set<string>([productId]);
  const out: Recommendation[] = [];
  for (const r of rels.slice(0, limit * 2)) {
    if (seen.has(r.relatedId)) continue;
    seen.add(r.relatedId);
    out.push({
      card: (await cardsFor(tenantId, [r.related as never]))[0].card,
      reason: r.kind === 'COMPLEMENTARY' ? 'COMPLEMENTARY' : 'SIMILAR',
      score: 90 - out.length,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** Session-aware recommendations (viewed → complementary; fallback featured). */
export async function recommendForSession(tenantId: string, sessionKey: string, limit = 4): Promise<Recommendation[]> {
  const viewed = await prisma.storeEvent.findMany({
    where: { tenantId, sessionKey, type: { in: ['product_viewed', 'add_to_cart'] } },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { productId: true },
  });
  const seenIds = [...new Set(viewed.map((v) => v.productId).filter((x): x is string => !!x))];
  const out: Recommendation[] = [];
  const seen = new Set<string>(seenIds);
  for (const pid of seenIds.slice(0, 4)) {
    const recs = await recommendForProduct(tenantId, pid, 2);
    for (const r of recs) {
      if (seen.has(r.card.id)) continue;
      seen.add(r.card.id);
      out.push({ card: r.card, reason: r.reason === 'COMPLEMENTARY' ? 'FREQUENTLY_COMBINED' : 'RECOMMENDED_FOR_YOU', score: r.score - 10 });
      if (out.length >= limit) return out;
    }
  }
  // Fallback: featured products
  const featured = await prisma.product.findMany({
    where: { tenantId, status: 'ACTIVE', featured: true },
    include: { category: { select: { nameAr: true, nameEn: true } }, images: { orderBy: { position: 'asc' } }, reviews: { where: { status: 'PUBLISHED' }, select: { rating: true, verified: true } } },
    take: limit,
  });
  for (const p of featured) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ card: (await cardsFor(tenantId, [p as never]))[0].card, reason: 'RECOMMENDED_FOR_YOU', score: 40 });
    if (out.length >= limit) break;
  }
  return out;
}

/** Best-match scoring for a structured need (Smart Request / assistant). */
export async function bestMatchForNeed(tenantId: string, needText: string, opts: { budget?: number | null; limit?: number } = {}): Promise<Recommendation[]> {
  const limit = opts.limit ?? 3;
  const tokens = normalizeArabic(needText).split(' ').filter((t) => t.length > 2);
  const products = await prisma.product.findMany({
    where: { tenantId, status: 'ACTIVE' },
    include: { category: { select: { nameAr: true, nameEn: true } }, images: { orderBy: { position: 'asc' } }, reviews: { where: { status: 'PUBLISHED' }, select: { rating: true, verified: true } } },
  });
  const scored = [];
  for (const p of products) {
    const hay = normalizeArabic([p.nameAr, p.nameEn, p.descriptionAr, p.descriptionEn, p.problemAr, p.problemEn, p.targetCustomerAr, p.targetCustomerEn, p.featuresAr, p.featuresEn, p.category?.nameAr ?? '', p.category?.nameEn ?? ''].join(' '));
    let score = 0;
    for (const t of tokens) if (hay.includes(t)) score += 10;
    if (opts.budget != null && opts.budget > 0) {
      const resolved = (await cardsFor(tenantId, [p as never]))[0].card;
      if (resolved.effectivePrice <= opts.budget) score += 15;
      else score -= 30; // over budget — deprioritize, do not hide silently
    }
    if (p.featured) score += 3;
    scored.push({ product: p, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score > 0).slice(0, limit);
  const cards = await cardsFor(tenantId, top.map((s) => s.product as never));
  return top.map((s, i) => ({
    card: cards[i].card,
    reason: opts.budget != null ? 'BUDGET_MATCH' : 'BEST_MATCH',
    score: s.score,
  }));
}

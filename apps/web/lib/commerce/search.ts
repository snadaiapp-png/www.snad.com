/**
 * SNAD — Smart Search (§8). Bilingual (Arabic/English) across name, SKU,
 * category, description and features. Typo handling is honest: Arabic
 * normalization (diacritics/alef forms/ta-marbuta) + prefix matching only —
 * SQLite/LIKE has no fuzzy index, so no full fuzzy-search claims.
 */
import { prisma } from '@/lib/db';
import { resolveCatalogPrices } from './pricing-engine';

export function normalizeArabic(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670]/g, '') // tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type StoreProductCard = {
  id: string; slug: string; sku: string; nameAr: string; nameEn: string;
  shortDescAr: string | null; shortDescEn: string | null;
  basePrice: number; effectivePrice: number; savings: number; savingsPct: number;
  offerEndsAt: string | null; offerNameAr: string | null; offerNameEn: string | null;
  currency: string; image: string | null; stock: number;
  availability: string; productType: string; featured: boolean;
  quoteOnly: boolean; ratingAvg: number | null; ratingCount: number;
  categoryNameAr: string | null; categoryNameEn: string | null;
};

type ProductRow = {
  id: string; slug: string; sku: string; nameAr: string; nameEn: string;
  shortDescAr: string | null; shortDescEn: string | null; descriptionAr: string | null; descriptionEn: string | null;
  featuresAr: string; featuresEn: string; price: number; offerPrice: number | null; vatRate: number;
  tenantId: string; categoryId: string | null; stock: number; availability: string;
  productType: string; featured: boolean; quoteOnly: boolean;
  category: { nameAr: string; nameEn: string } | null;
  images: { url: string; isMain: boolean; position: number; alt: string }[];
  reviews: { rating: number; verified: boolean }[];
};

export function toCard(p: ProductRow, price: { effectivePrice: number; basePrice: number; savings: number; savingsPct: number; offerEndsAt: string | null; offerNameAr: string | null; offerNameEn: string | null }): StoreProductCard {
  const verified = p.reviews.filter((r) => r.verified);
  const avg = verified.length > 0 ? Math.round((verified.reduce((s, r) => s + r.rating, 0) / verified.length) * 10) / 10 : null;
  const main = p.images.find((i) => i.isMain) ?? p.images[0];
  return {
    id: p.id, slug: p.slug, sku: p.sku, nameAr: p.nameAr, nameEn: p.nameEn,
    shortDescAr: p.shortDescAr, shortDescEn: p.shortDescEn,
    basePrice: price.basePrice, effectivePrice: price.effectivePrice,
    savings: price.savings, savingsPct: price.savingsPct,
    offerEndsAt: price.offerEndsAt, offerNameAr: price.offerNameAr, offerNameEn: price.offerNameEn,
    currency: 'SAR', image: main?.url ?? null, stock: p.stock,
    availability: p.availability, productType: p.productType, featured: p.featured,
    quoteOnly: p.quoteOnly, ratingAvg: avg, ratingCount: verified.length,
    categoryNameAr: p.category?.nameAr ?? null, categoryNameEn: p.category?.nameEn ?? null,
  };
}

/** Score a product against a normalized query. Only real field matches score. */
function scoreProduct(p: ProductRow, nq: string, raw: string): number {
  if (!nq) return 1;
  let score = 0;
  const nNameAr = normalizeArabic(p.nameAr); const nNameEn = normalizeArabic(p.nameEn);
  const nSku = p.sku.toLowerCase();
  const nCat = normalizeArabic(p.category?.nameAr ?? '') + ' ' + (p.category?.nameEn ?? '').toLowerCase();
  const nDesc = normalizeArabic((p.descriptionAr ?? '') + ' ' + (p.descriptionEn ?? ''));
  let feats = '';
  try { feats = JSON.parse(p.featuresAr).join(' ') + ' ' + JSON.parse(p.featuresEn).join(' '); } catch { /* empty */ }
  const nFeat = normalizeArabic(feats);
  if (nSku === raw.toLowerCase() || nSku === nq) score += 120;
  else if (nSku.includes(raw.toLowerCase())) score += 60;
  if (nNameAr.includes(nq) || nNameEn.includes(nq)) score += 80;
  else if (nq.split(' ').every((t) => t && (nNameAr.includes(t) || nNameEn.includes(t)))) score += 50;
  if (nCat.includes(nq)) score += 30;
  if (nDesc.includes(nq)) score += 20;
  if (nFeat.includes(nq)) score += 15;
  if (score === 0) return 0; // featured boost must NEVER create a false match
  if (p.featured) score += 2;
  return score;
}

export type CatalogFilters = {
  q?: string; categorySlug?: string; collectionSlug?: string;
  minPrice?: number; maxPrice?: number; onlyOffers?: boolean;
  availability?: string; productType?: string; minRating?: number;
  sort?: 'featured' | 'price_asc' | 'price_desc' | 'newest' | 'rating';
  page?: number; pageSize?: number;
};

export async function searchCatalog(tenantId: string, f: CatalogFilters) {
  const page = Math.max(1, f.page ?? 1);
  const pageSize = Math.min(48, Math.max(1, f.pageSize ?? 12));
  const rows = (await prisma.product.findMany({
    where: { tenantId, status: 'ACTIVE' },
    include: {
      category: { select: { nameAr: true, nameEn: true } },
      images: { select: { url: true, isMain: true, position: true, alt: true }, orderBy: { position: 'asc' } },
      reviews: { where: { status: 'PUBLISHED' }, select: { rating: true, verified: true } },
    },
    orderBy: { createdAt: 'asc' },
  })) as unknown as ProductRow[];

  const prices = await resolveCatalogPrices(rows);
  let cards = rows.map((p) => ({ row: p, card: toCard(p, prices.get(p.id)!) }));

  // Filters (server-side, computed on resolved prices — never client prices)
  if (f.q && f.q.trim()) {
    const nq = normalizeArabic(f.q.trim());
    cards = cards.map((c) => ({ ...c, _score: scoreProduct(c.row, nq, f.q!.trim()) })).filter((c) => (c as { _score?: number })._score! > 0);
    cards.sort((a, b) => ((b as { _score?: number })._score ?? 0) - ((a as { _score?: number })._score ?? 0));
  }
  if (f.categorySlug) cards = cards.filter((c) => c.row.category && slugify(c.row.category.nameEn) === f.categorySlug || slugify(c.row.category?.nameAr ?? '') === f.categorySlug);
  if (f.minPrice != null) cards = cards.filter((c) => c.card.effectivePrice >= f.minPrice!);
  if (f.maxPrice != null) cards = cards.filter((c) => c.card.effectivePrice <= f.maxPrice!);
  if (f.onlyOffers) cards = cards.filter((c) => c.card.savings > 0);
  if (f.availability) cards = cards.filter((c) => c.card.availability === f.availability);
  if (f.productType) cards = cards.filter((c) => c.card.productType === f.productType);
  if (f.minRating != null) cards = cards.filter((c) => c.card.ratingAvg != null && c.card.ratingAvg >= f.minRating!);

  if (!f.q || !f.q.trim()) {
    switch (f.sort) {
      case 'price_asc': cards.sort((a, b) => a.card.effectivePrice - b.card.effectivePrice); break;
      case 'price_desc': cards.sort((a, b) => b.card.effectivePrice - a.card.effectivePrice); break;
      case 'newest': cards.sort((a, b) => (b.row as unknown as { createdAt?: Date }).createdAt?.getTime()! - (a.row as unknown as { createdAt?: Date }).createdAt?.getTime()!); break;
      case 'rating': cards.sort((a, b) => (b.card.ratingAvg ?? 0) - (a.card.ratingAvg ?? 0)); break;
      default: cards.sort((a, b) => Number(b.card.featured) - Number(a.card.featured) || a.card.effectivePrice - b.card.effectivePrice);
    }
  }

  const total = cards.length;
  const paged = cards.slice((page - 1) * pageSize, page * pageSize).map((c) => c.card);
  return { products: paged, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function suggestionsFor(tenantId: string, q: string, limit = 6) {
  const nq = normalizeArabic(q);
  if (!nq) return [];
  const rows = await prisma.product.findMany({
    where: { tenantId, status: 'ACTIVE' },
    select: { slug: true, nameAr: true, nameEn: true, sku: true, category: { select: { nameAr: true, nameEn: true } } },
  });
  const scored = rows
    .map((r) => ({ r, s: scoreProduct(r as unknown as ProductRow, nq, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit);
  return scored.map((x) => ({ slug: x.r.slug, label: x.r.nameAr, labelEn: x.r.nameEn, sku: x.r.sku }));
}

export function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
}

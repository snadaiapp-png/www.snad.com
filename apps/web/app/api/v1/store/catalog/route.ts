import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { searchCatalog, slugify } from '@/lib/commerce/search';
import { track, getTrackKey } from '@/lib/commerce/tracking';

// Public storefront catalog — filters/sort/pagination computed server-side on
// server-resolved prices. Records search events (journey tracking §27).
async function GET_impl(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    if (!tenant.storefrontEnabled) return ok({ storeClosed: true, storeNameAr: tenant.storeNameAr, storeNameEn: tenant.storeNameEn });

    const q = url.searchParams.get('q')?.trim() ?? '';
    const result = await searchCatalog(tenant.id, {
      q: q || undefined,
      categorySlug: url.searchParams.get('category') || undefined,
      collectionSlug: url.searchParams.get('collection') || undefined,
      minPrice: url.searchParams.get('minPrice') ? Number(url.searchParams.get('minPrice')) : undefined,
      maxPrice: url.searchParams.get('maxPrice') ? Number(url.searchParams.get('maxPrice')) : undefined,
      onlyOffers: url.searchParams.get('offers') === '1',
      availability: url.searchParams.get('availability') || undefined,
      productType: url.searchParams.get('type') || undefined,
      minRating: url.searchParams.get('minRating') ? Number(url.searchParams.get('minRating')) : undefined,
      sort: (url.searchParams.get('sort') as 'featured' | 'price_asc' | 'price_desc' | 'newest' | 'rating' | null) ?? undefined,
      page: Number(url.searchParams.get('page') ?? '1') || 1,
      pageSize: Number(url.searchParams.get('pageSize') ?? '12') || 12,
    });

    const [categories, collections] = await Promise.all([
      prisma.category.findMany({ where: { tenantId: tenant.id, products: { some: { status: 'ACTIVE' } } }, select: { id: true, nameAr: true, nameEn: true } }),
      prisma.collection.findMany({ where: { tenantId: tenant.id, status: 'PUBLISHED' }, select: { id: true, slug: true, nameAr: true, nameEn: true }, orderBy: { position: 'asc' } }),
    ]);

    // Journey: search terms (zero-result searches recorded too — feeds §30)
    if (q) {
      const sessionKey = await getTrackKey();
      await track(tenant.id, result.total === 0 ? 'search_zero' : 'search', { sessionKey, meta: { q: q.slice(0, 80) } });
    }

    return ok({
      store: { nameAr: tenant.storeNameAr, nameEn: tenant.storeNameEn, currency: 'SAR', taxRate: tenant.taxRate, slug: tenant.slug },
      categories: categories.map((c) => ({ ...c, slug: slugify(c.nameEn) })),
      collections,
      ...result,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

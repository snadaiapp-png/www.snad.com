import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { getCartKey } from '@/lib/store/cart';
import { resolveProductPrice } from '@/lib/commerce/pricing-engine';
import { track, getTrackKey } from '@/lib/commerce/tracking';

// Wishlist (§27/§29) — anonymous per-session, minimal.
async function wishlistView(cartKey: string, tenantId: string) {
  const rows = await prisma.wishlistItem.findMany({
    where: { cartKey },
    orderBy: { createdAt: 'desc' },
    include: { product: { include: { category: { select: { nameAr: true, nameEn: true } }, images: { orderBy: { position: 'asc' } }, reviews: { where: { status: 'PUBLISHED', verified: true }, select: { rating: true, verified: true } } } } },
  });
  const out = [];
  for (const r of rows) {
    if (r.product.status !== 'ACTIVE') continue;
    const price = await resolveProductPrice(r.product);
    out.push({
      productId: r.product.id, slug: r.product.slug, nameAr: r.product.nameAr, nameEn: r.product.nameEn,
      image: r.product.images.find((i) => i.isMain)?.url ?? r.product.images[0]?.url ?? null,
      unitPriceSAR: price.effectivePrice, savingsSAR: price.savings, offerEndsAt: price.offerEndsAt,
      availability: r.product.availability, quoteOnly: r.product.quoteOnly, stock: r.product.stock,
    });
  }
  return { items: out };
}

async function GET_impl(req: NextRequest) {
  try {
    const slug = new URL(req.url).searchParams.get('slug') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    return ok(await wishlistView(cartKey, tenant.id));
  } catch (e) { return handleApiError(e); }
}

const schema = z.object({ slug: z.string().min(1), productId: z.string().min(1) });

async function POST_impl(req: NextRequest) {
  try {
    const parsed = await parseBody(req, schema);
    if ('response' in parsed) return parsed.response;
    const tenant = await storeTenantBySlug(parsed.data.slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const product = await prisma.product.findFirst({ where: { id: parsed.data.productId, tenantId: tenant.id, status: 'ACTIVE' } });
    if (!product) return fail(404, 'PRODUCT_NOT_FOUND');
    const cartKey = await getCartKey(parsed.data.slug);
    await prisma.wishlistItem.upsert({
      where: { cartKey_productId: { cartKey, productId: product.id } },
      create: { cartKey, tenantId: tenant.id, productId: product.id },
      update: {},
    });
    const sessionKey = await getTrackKey();
    await track(tenant.id, 'wishlist_added', { sessionKey, productId: product.id });
    return ok(await wishlistView(cartKey, tenant.id), 201);
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const productId = url.searchParams.get('productId') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant) return fail(404, 'STORE_NOT_AVAILABLE');
    const cartKey = await getCartKey(slug);
    await prisma.wishlistItem.deleteMany({ where: { cartKey, productId } });
    return ok(await wishlistView(cartKey, tenant.id));
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

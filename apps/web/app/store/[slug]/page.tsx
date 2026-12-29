import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { storeClient, withRequestScope, unscopedClient } from '@/lib/db';
import ProductView from '@/components/modules/commerce/product-view';
import { appearanceVars } from '@/lib/commerce/appearance-vars';
import { getPublishedAppearance } from '@/lib/commerce/appearance';
import { resolveProductPrice } from '@/lib/commerce/pricing-engine';
import { JsonLd, productLd } from '@/components/seo/json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/**
 * ORDER 16D — public product pages resolve the tenant first via the SECURITY
 * DEFINER reference lookup (ACTIVE products only), then bind the request's DB
 * scope; every product/tenant read below is tenant-scoped at the database
 * layer instead of reaching across tenants from an unscoped client.
 */
async function productRefBySlug(slug: string): Promise<{ id: string; tenantId: string } | null> {
  const rows = await unscopedClient.$queryRaw<{ payload: { id: string; tenantId: string } | null }[]>`
    SELECT sanad_store_product_ref(${slug}::text) AS payload`;
  return rows[0]?.payload ?? null;
}

type Props = { params: Promise<{ slug: string }> };

async function generateMetadata_impl({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const ref = await productRefBySlug(slug);
  if (!ref) return { title: 'SNAD Store' };
  // ORDER 16D-R: pools are credential-bound (session/slug). The product's
  // tenant slug is resolved DB-side (Tenant read is public-reference), then
  // the slug plane — a DB-validated ACTIVE storefront — carries the reads.
  const tenantRow = await unscopedClient.tenant.findUnique({ where: { id: ref.tenantId }, select: { slug: true } });
  if (!tenantRow) return { title: 'SNAD Store' };
  const db = storeClient(tenantRow.slug);
  const product = await db.product.findUnique({ where: { slug }, select: { nameAr: true, nameEn: true, seoTitle: true, seoDescription: true, shortDescAr: true } });
  if (!product) return { title: 'SNAD Store' };
  return {
    title: product.seoTitle ?? `${product.nameAr} | متجر سند`,
    description: product.seoDescription ?? product.shortDescAr ?? undefined,
    // V4.1 §3 — canonical URL for the product page
    alternates: { canonical: `/store/${slug}` },
  };
}

async function ProductPage_impl({ params }: Props) {
  const { slug } = await params;
  const ref = await productRefBySlug(slug);
  if (!ref) notFound();
  const tenantRow = await unscopedClient.tenant.findUnique({ where: { id: ref.tenantId }, select: { slug: true } });
  if (!tenantRow) notFound();
  const db = storeClient(tenantRow.slug);
  const product = await db.product.findUnique({ where: { slug }, select: { id: true, status: true, tenantId: true } });
  if (!product || product.status !== 'ACTIVE') notFound();
  const tenant = await db.tenant.findUnique({ where: { id: product.tenantId }, select: { slug: true, currency: true } });
  if (!tenant) notFound();
  const appearance = await getPublishedAppearance();
  // V4.1 §3 — SEO JSON-LD: Product + Offer from the REAL resolved price
  const full = await db.product.findUnique({
    where: { slug },
    select: { nameAr: true, nameEn: true, shortDescAr: true, shortDescEn: true, price: true, offerPrice: true, vatRate: true, categoryId: true, availability: true, images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } } },
  });
  let ld: Record<string, unknown> | null = null;
  if (full) {
    const rp = await resolveProductPrice({ id: product.id, tenantId: product.tenantId, categoryId: full.categoryId, price: full.price, offerPrice: full.offerPrice, vatRate: full.vatRate });
    ld = productLd({
      name: full.nameAr,
      description: full.shortDescEn ?? full.shortDescAr ?? undefined,
      url: `${SITE_URL}/store/${slug}`,
      image: full.images[0]?.url && full.images[0].url.startsWith('http') ? full.images[0].url : full.images[0]?.url ? `${SITE_URL}${full.images[0].url}` : undefined,
      price: rp.effectivePrice,
      currency: tenant.currency || 'SAR',
      inStock: full.availability !== 'OUT_OF_STOCK',
      sku: product.id,
    });
  }
  return (
    <div style={appearanceVars(appearance?.tokens) as unknown as React.CSSProperties}>
      {ld && <JsonLd data={ld} />}
      <ProductView productSlug={slug} storeSlug={tenant.slug} />
    </div>
  );
}

export default function ProductPage(...args: Parameters<typeof ProductPage_impl>) {
  return withRequestScope(() => ProductPage_impl(...args));
}

export async function generateMetadata(...args: Parameters<typeof generateMetadata_impl>) {
  return withRequestScope(() => generateMetadata_impl(...args));
}

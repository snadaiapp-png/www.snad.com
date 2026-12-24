import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import ProductView from '@/components/modules/commerce/product-view';
import { appearanceVars } from '@/lib/commerce/appearance-vars';
import { getPublishedAppearance } from '@/lib/commerce/appearance';
import { resolveProductPrice } from '@/lib/commerce/pricing-engine';
import { JsonLd, productLd } from '@/components/seo/json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await prisma.product.findUnique({ where: { slug }, select: { nameAr: true, nameEn: true, seoTitle: true, seoDescription: true, shortDescAr: true } });
  if (!product) return { title: 'SNAD Store' };
  return {
    title: product.seoTitle ?? `${product.nameAr} | متجر سند`,
    description: product.seoDescription ?? product.shortDescAr ?? undefined,
    // V4.1 §3 — canonical URL for the product page
    alternates: { canonical: `/store/${slug}` },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const product = await prisma.product.findUnique({ where: { slug }, select: { id: true, status: true, tenantId: true } });
  if (!product || product.status !== 'ACTIVE') notFound();
  const tenant = await prisma.tenant.findUnique({ where: { id: product.tenantId }, select: { slug: true, currency: true } });
  if (!tenant) notFound();
  const appearance = await getPublishedAppearance();
  // V4.1 §3 — SEO JSON-LD: Product + Offer from the REAL resolved price
  const full = await prisma.product.findUnique({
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

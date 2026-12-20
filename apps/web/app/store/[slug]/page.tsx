import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import ProductView from '@/components/modules/commerce/product-view';
import { appearanceVars } from '@/lib/commerce/appearance-vars';
import { getPublishedAppearance } from '@/lib/commerce/appearance';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await prisma.product.findUnique({ where: { slug }, select: { nameAr: true, nameEn: true, seoTitle: true, seoDescription: true, shortDescAr: true } });
  if (!product) return { title: 'SNAD Store' };
  return {
    title: product.seoTitle ?? `${product.nameAr} | متجر سند`,
    description: product.seoDescription ?? product.shortDescAr ?? undefined,
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const product = await prisma.product.findUnique({ where: { slug }, select: { id: true, status: true, tenantId: true } });
  if (!product || product.status !== 'ACTIVE') notFound();
  const tenant = await prisma.tenant.findUnique({ where: { id: product.tenantId }, select: { slug: true } });
  if (!tenant) notFound();
  const appearance = await getPublishedAppearance();
  return (
    <div style={appearanceVars(appearance?.tokens) as unknown as React.CSSProperties}>
      <ProductView productSlug={slug} storeSlug={tenant.slug} />
    </div>
  );
}

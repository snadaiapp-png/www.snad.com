import { cookies } from 'next/headers';
import type { Metadata } from 'next';
import { getDict } from '@/lib/locale-server';
import { prisma } from '@/lib/db';
import StorefrontClient from '@/components/modules/storefront';
import { JsonLd, productListLd } from '@/components/seo/json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

// V4.1 §3 — canonical URL for the storefront
export const metadata: Metadata = {
  alternates: { canonical: '/store' },
};

export default async function StorePage() {
  const { d, locale } = await getDict();
  const store = await cookies();
  // Default development storefront slug; cart/checkout pass it through.
  const slug = store.get('sanad_demo_slug')?.value ?? 'snad-demo';
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  const items = tenant
    ? await prisma.product.findMany({
        where: { tenantId: tenant.id, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        take: 12,
        select: { slug: true, nameAr: true, nameEn: true },
      })
    : [];
  return (
    <>
      {/* V4.1 §3 — SEO JSON-LD: catalog ItemList (real products only) */}
      <JsonLd
        data={productListLd(
          'SNAD Store',
          `${SITE_URL}/store`,
          items.map((p) => ({ name: locale === 'ar' ? p.nameAr : p.nameEn, url: `${SITE_URL}/store/${p.slug}` })),
        )}
      />
      <StorefrontClient d={d} locale={locale} slug={slug} />
    </>
  );
}

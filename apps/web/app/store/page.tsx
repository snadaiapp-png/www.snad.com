import { cookies } from 'next/headers';
import type { Metadata } from 'next';
import { getDict } from '@/lib/locale-server';
import { prisma, withRequestScope, scopedClient } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import StorefrontClient from '@/components/modules/storefront';
import { JsonLd, productListLd } from '@/components/seo/json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

// V4.1 §3 — canonical URL for the storefront
export const metadata: Metadata = {
  alternates: { canonical: '/store' },
};

async function StorePage_impl() {
  const { d, locale } = await getDict();
  const store = await cookies();
  // Default development storefront slug; cart/checkout pass it through.
  const slug = store.get('sanad_demo_slug')?.value ?? 'snad-demo';
  // V4.1 recovery FIX-01 — demo-data disclosure signal for the storefront
  // footer. Mirrors the seed guard convention in prisma/seed.mjs: demo data is
  // present in development, or in a disposable environment explicitly seeded
  // with SANAD_SEED_DEMO=1. A production environment serving real commercial
  // data (NODE_ENV=production, SANAD_SEED_DEMO unset) never shows the notice.
  const demoData = process.env.NODE_ENV !== 'production' || process.env.SANAD_SEED_DEMO === '1';
  // ORDER 16D — the slug resolves through the SECURITY DEFINER lookup and
  // binds the page's DB scope before any product query.
  const tenant = await storeTenantBySlug(slug);
  const items = tenant
    ? await scopedClient(tenant.id).product.findMany({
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
      <StorefrontClient d={d} locale={locale} slug={slug} demoData={demoData} />
    </>
  );
}

export default function StorePage(...args: Parameters<typeof StorePage_impl>) {
  return withRequestScope(() => StorePage_impl(...args));
}

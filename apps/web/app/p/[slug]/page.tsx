import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { getDict } from '@/lib/locale-server';
import { getSiteSettings, getBrandingAssets } from '@/lib/site-settings';
import BrandLogo from '@/components/ui/brand-logo';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import { JsonLd, articleLd } from '@/components/seo/json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

type Props = { params: Promise<{ slug: string }> };

async function fetchPublishedPage(slug: string) {
  return prisma.cmsPage.findFirst({
    where: { slug, status: 'PUBLISHED' },
    include: { sections: { orderBy: { position: 'asc' } } },
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await fetchPublishedPage(slug);
  if (!page) return {};
  return {
    title: page.seoTitle || page.titleAr,
    description: page.seoDescription || undefined,
    openGraph: {
      title: page.ogTitle || page.seoTitle || page.titleAr,
      description: page.ogDescription || page.seoDescription || undefined,
      images: page.ogImageId ? [{ url: `/api/v1/media/${page.ogImageId}/raw` }] : undefined,
    },
    alternates: { canonical: `/p/${page.slug}` },
  };
}

// Public CMS page — published sections only, DRAFT pages are never visible here.
export default async function PublicCmsPage({ params }: Props) {
  const { slug } = await params;
  const page = await fetchPublishedPage(slug);
  if (!page) notFound();

  const { d, locale } = await getDict();
  const rtl = locale === 'ar';
  const [settings, branding] = await Promise.all([getSiteSettings(), getBrandingAssets()]);
  const contactEmail = settings['contact.email'] || 'snad.ai.app@gmail.com';

  function items(secData: string | null): Record<string, string>[] {
    try {
      const parsed = secData ? (JSON.parse(secData) as { items?: unknown }) : {};
      return Array.isArray(parsed.items) ? (parsed.items as Record<string, string>[]) : [];
    } catch { return []; }
  }

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      {/* V4.1 §3 — SEO JSON-LD: Article */}
      <JsonLd data={articleLd({ headline: rtl ? page.titleAr : page.titleEn || page.titleAr, url: `${SITE_URL}/p/${page.slug}`, datePublished: page.createdAt, dateModified: page.updatedAt })} />
      <header className="sticky top-0 z-40 border-b border-ink-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandLogo height={40} priority src={branding['branding.logo.main']} />
            <span>
              <span className="block text-lg font-black leading-none text-ink-900">{d.common.appName}</span>
              <span className="block text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD</span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <LocaleSwitcherClient locale={locale as 'ar' | 'en'} className="chip" />
            <Link href="/" className="btn-ghost btn-sm">{d.common.back}</Link>
          </div>
        </div>
      </header>

      <main>
        <section className="bg-white py-12">
          <div className="mx-auto max-w-4xl px-4">
            <h1 className="text-4xl font-black text-ink-900">{rtl ? page.titleAr : page.titleEn}</h1>
          </div>
        </section>

        {page.sections.filter((s) => !s.hidden).map((sec) => (
          <section key={sec.id} className={sec.type === 'hero' ? 'bg-ink-900 py-16 text-white' : 'mx-auto max-w-4xl px-4 py-12'}>
            <div className={sec.type === 'hero' ? 'mx-auto max-w-4xl px-4' : ''}>
              {sec.titleAr || sec.titleEn ? (
                <h2 className={`text-2xl font-black ${sec.type === 'hero' ? 'text-white' : 'text-ink-900'}`}>{rtl ? sec.titleAr : sec.titleEn || sec.titleAr}</h2>
              ) : null}
              {(rtl ? sec.bodyAr : sec.bodyEn || sec.bodyAr) ? (
                <div
                  className={`prose-sm mt-4 leading-relaxed ${sec.type === 'hero' ? 'text-white/80' : 'text-ink-700'}`}
                  dangerouslySetInnerHTML={{ __html: (rtl ? sec.bodyAr : sec.bodyEn || sec.bodyAr) ?? '' }}
                />
              ) : null}

              {/* data-driven content */}
              {['features', 'cards'].includes(sec.type) ? (
                <div className="mt-8 grid gap-4 md:grid-cols-3">
                  {items(sec.data).map((it, i) => (
                    <div key={i} className="card-p">
                      <h3 className="font-extrabold text-ink-900">{rtl ? it.titleAr : it.titleEn || it.titleAr}</h3>
                      <p className="mt-2 text-sm text-ink-700/70">{rtl ? it.descAr : it.descEn || it.descAr}</p>
                    </div>
                  ))}
                </div>
              ) : null}
              {sec.type === 'faq' ? (
                <div className="mt-8 space-y-3">
                  {items(sec.data).map((it, i) => (
                    <details key={i} className="card-p">
                      <summary className="cursor-pointer font-extrabold text-ink-900">{rtl ? it.qAr : it.qEn || it.qAr}</summary>
                      <p className="mt-2 text-sm text-ink-700/80">{rtl ? it.aAr : it.aEn || it.aAr}</p>
                    </details>
                  ))}
                </div>
              ) : null}
              {['hero', 'cta'].includes(sec.type) && (() => {
                try {
                  const data = sec.data ? (JSON.parse(sec.data) as { ctaLabel?: string; ctaHref?: string }) : {};
                  if (!data.ctaLabel || !data.ctaHref) return null;
                  return (
                    <Link href={data.ctaHref} className="btn-primary btn-lg mt-8">{data.ctaLabel}</Link>
                  );
                } catch { return null; }
              })()}
            </div>
          </section>
        ))}
      </main>

      <footer className="border-t border-ink-100 bg-white py-8 text-center">
        <div className="mx-auto max-w-6xl px-4">
          <div className="flex justify-center"><BrandLogo height={44} src={branding['branding.logo.main']} /></div>
          <a href={`mailto:${contactEmail}`} className="mt-2 inline-block text-xs font-bold text-sanad-600" dir="ltr">{contactEmail}</a>
          <p className="tiny-note mt-2">© {new Date().getFullYear()} {d.landing.footerRights}</p>
        </div>
      </footer>
    </div>
  );
}

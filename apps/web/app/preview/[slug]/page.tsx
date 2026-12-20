import { notFound } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { getDict } from '@/lib/locale-server';
import { hasPermission } from '@/lib/security/permissions';
import { stripTags } from '@/lib/rich-text';

type Props = { params: Promise<{ slug: string }> };

// Admin-only PREVIEW: renders the DRAFT state (hidden sections included)
// before publishing. Anonymous users get 404 — drafts never leak publicly.
export default async function PreviewCmsPage({ params }: Props) {
  const { slug } = await params;
  const user = await getSessionUser();
  if (!user || !hasPermission(user.role, 'content.view')) notFound();

  const page = await prisma.cmsPage.findUnique({
    where: { slug },
    include: { sections: { orderBy: { position: 'asc' } } },
  });
  if (!page) notFound();

  const { d, locale } = await getDict();
  const rtl = locale === 'ar';

  function items(secData: string | null): Record<string, string>[] {
    try {
      const parsed = secData ? (JSON.parse(secData) as { items?: unknown }) : {};
      return Array.isArray(parsed.items) ? (parsed.items as Record<string, string>[]) : [];
    } catch { return []; }
  }

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <div className="sticky top-0 z-40 border-b border-amber-200 bg-amber-50">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2.5">
          <p className="text-xs font-black text-amber-800">
            {ac_preview(locale)} — {page.status === 'PUBLISHED' ? d.ac.published : d.ac.draft}
          </p>
          <Link href="/admin/content" className="btn-ghost btn-sm">{d.common.back}</Link>
        </div>
      </div>

      <main className="mx-auto max-w-4xl px-4 py-10">
        <h1 className="text-4xl font-black text-ink-900">{rtl ? page.titleAr : page.titleEn}</h1>
        {page.sections.length === 0 ? <p className="mt-6 text-sm text-ink-700/60">{d.ac.emptyPage}</p> : null}

        {page.sections.map((sec, i) => (
          <section key={sec.id} className="mt-8 rounded-xl border border-ink-100 bg-white p-6">
            <p className="tiny-note mb-2">
              #{i + 1} · {sec.type}{sec.hidden ? ` · ${d.ac.hide}` : ''}
            </p>
            {sec.titleAr || sec.titleEn ? (
              <h2 className="text-2xl font-black text-ink-900">{rtl ? sec.titleAr : sec.titleEn || sec.titleAr}</h2>
            ) : null}
            {(rtl ? sec.bodyAr : sec.bodyEn || sec.bodyAr) ? (
              <div className="prose-sm mt-4 leading-relaxed text-ink-700"
                dangerouslySetInnerHTML={{ __html: (rtl ? sec.bodyAr : sec.bodyEn || sec.bodyAr) ?? '' }} />
            ) : null}
            {['features', 'cards'].includes(sec.type) ? (
              <div className="mt-6 grid gap-4 md:grid-cols-3">
                {items(sec.data).map((it, j) => (
                  <div key={j} className="card-p">
                    <h3 className="font-extrabold text-ink-900">{stripTags(rtl ? it.titleAr : it.titleEn || it.titleAr)}</h3>
                    <p className="mt-2 text-sm text-ink-700/70">{stripTags(rtl ? it.descAr : it.descEn || it.descAr)}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {sec.type === 'faq' ? (
              <div className="mt-6 space-y-3">
                {items(sec.data).map((it, j) => (
                  <details key={j} className="card-p">
                    <summary className="cursor-pointer font-extrabold text-ink-900">{stripTags(rtl ? it.qAr : it.qEn || it.qAr)}</summary>
                    <p className="mt-2 text-sm text-ink-700/80">{stripTags(rtl ? it.aAr : it.aEn || it.aAr)}</p>
                  </details>
                ))}
              </div>
            ) : null}
          </section>
        ))}
      </main>
    </div>
  );
}

function ac_preview(locale: string): string {
  return locale === 'ar' ? 'معاينة (مسودة/منشور) — ليست ظاهرة للعامة' : 'PREVIEW — not visible to the public';
}

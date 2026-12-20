import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDict } from '@/lib/locale-server';
import { gatePage } from '@/lib/auth/page-gate';
import SettingsClient from '@/components/admin/settings-client';

export const metadata = { title: 'Admin — SEO' };

export default async function AdminSeoPage() {
  await gatePage('seo.view');
  const { d, locale } = await getDict();
  return (
    <div className="space-y-6">
      <SettingsClient d={d} locale={locale} group="seo" />
      <div className="card">
        <div className="ac-section-title">
          <h2 className="font-extrabold text-ink-900">{d.ac.seoPerPage}</h2>
          <Link href="/admin/content" className="link text-xs">{d.ac.navContent} →</Link>
        </div>
        <p className="px-5 py-4 text-sm text-ink-700">
          {d.ac.seoMetaTitle} · {d.ac.seoMetaDesc} · {d.ac.ogTitle} · {d.ac.ogDesc} · {d.ac.ogImage}
        </p>
      </div>
    </div>
  );
}

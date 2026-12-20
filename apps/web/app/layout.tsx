import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import { dirOf } from '@/lib/i18n';
import { LOCALE_COOKIE_LABEL } from '@/lib/locale-server';
import { LocaleProvider } from '@/components/providers/locale-context';
import { getSiteSettings } from '@/lib/site-settings';

export async function generateMetadata(): Promise<Metadata> {
  // Global SEO from Admin → SEO (SiteSetting) — database is the source of truth.
  const s = await getSiteSettings();
  const title = s['seo.defaultTitle'] || 'SNAD — سند | منصة التجارة الذكية';
  const description = s['seo.defaultDescription'] || 'SNAD — منصة التجارة الذكية: استقطاب، فهم احتياج، توصية، فرص بيعية، إتمام البيع، دعم، واحتفاظ بالعملاء. Intelligent commerce platform.';
  return {
    title: { default: title, template: '%s | SNAD سند' },
    description,
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
    openGraph: {
      title: s['seo.ogTitle'] || title,
      description: s['seo.ogDescription'] || description,
    },
  };
}

export const viewport: Viewport = {
  themeColor: '#1e6f5e',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const locale = store.get(LOCALE_COOKIE_LABEL)?.value === 'en' ? 'en' : 'ar';
  return (
    <html lang={locale} dir={dirOf(locale)} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
      </body>
    </html>
  );
}

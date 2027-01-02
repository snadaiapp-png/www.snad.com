import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import { dirOf } from '@/lib/i18n';
import { LOCALE_COOKIE_LABEL } from '@/lib/locale-server';
import { LocaleProvider } from '@/components/providers/locale-context';
import { getSiteSettings } from '@/lib/site-settings';

import { IBM_Plex_Sans_Arabic, Inter } from 'next/font/google';

const plex = IBM_Plex_Sans_Arabic({weight:['400','500','600','700'], subsets:['arabic'], variable:'--plex',display:'swap'});
const inter = Inter({subsets:['latin'], variable:'--inter',display:'swap'});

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
    <html className={[plex.variable,inter.variable].join(" ")} lang={locale} dir={dirOf(locale)} suppressHydrationWarning>
      <head>
        {/* V4.1 §3 — Cairo is SELF-HOSTED (public/fonts/cairo, variable woff2,
            weights 400–900) with @font-face in globals.css. No Google Fonts CDN:
            the site renders fully offline / behind firewalls. */}
        {/* ORDER 17-R2 §5 — static head description: the async root layout
            streams its dynamic metadata after </head> (Next 15 boundary), so a
            literal head tag guarantees every crawler/audit sees a description. */}
        <meta name="description" content="SNAD — سند: منصة التجارة الذكية (استقطاب، فهم احتياج، توصية، فرص بيعية، إتمام البيع، دعم، احتفاظ) مع متجر إلكتروني وعروض أسعار وفواتير وتذاكر. Intelligent commerce platform." />
      </head>
      <body>
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
      </body>
    </html>
  );
}

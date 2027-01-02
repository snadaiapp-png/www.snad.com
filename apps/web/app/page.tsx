import Link from 'next/link';
import type { Metadata } from 'next';
import { getDict } from '@/lib/locale-server';
import { getSiteSettings, getBrandingAssets } from '@/lib/site-settings';
import { getPublishedPlans } from '@/lib/pricing';
import { prisma } from '@/lib/db';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';
import ContactForm from '@/components/modules/contact-form';
import { num } from '@/lib/format';
import { JsonLd, organizationLd, webSiteLd } from '@/components/seo/json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

// V4.1 §3 — canonical URL for the landing page
export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

const MODULES = [
  { icon: 'M12 21c-4 0-7-3-7-7 0-6 3-9 7-9s7 3 7 9c0 4-3 7-7 7z', k: 'tickets' },
  { icon: 'M13 3L4 14h6l-1 7 9-11h-6z', k: 'leads' },
  { icon: 'M3 17l6-6 4 4 8-8', k: 'opportunities' },
  { icon: 'M6 2h9l4 4v16H6zM9 9h7M9 13h7', k: 'quotations' },
  { icon: 'M4 6h16M4 12h16M4 18h10', k: 'orders' },
  { icon: 'M5 3h14v18l-3-2-3 2-3-2-3 2zM9 8h6', k: 'invoices' },
  { icon: 'M4 4h16v6H4zM4 14h16v6H4z', k: 'products' },
  { icon: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 100 8', k: 'ai' },
  { icon: 'M3 8l4-5h10l4 5M5 12v8h14v-8', k: 'marketplace' },
];

const FLOW = ['flow1', 'flow2', 'flow3', 'flow4', 'flow5', 'flow6', 'flow7'];
const WHY = ['why1', 'why2', 'why3', 'why4'];

const SOCIAL_ICONS: Record<string, string> = {
  instagram: 'M16 3H8a5 5 0 00-5 5v8a5 5 0 005 5h8a5 5 0 005-5V8a5 5 0 00-5-5zm-4 5.5A3.5 3.5 0 1112 15.5 3.5 3.5 0 0112 8.5zM17.2 6.8a.9.9 0 11-.9-.9.9.9 0 01.9.9z',
  x: 'M4 4l7.1 9.3L4.4 20h2.5l5.4-5.4 4 5.4H20l-7.4-9.8L18.9 4h-2.5l-4.7 4.9L8 4z',
  tiktok: 'M14 3v10.6a3.4 3.4 0 11-2.4-3.2V7.6A6.4 6.4 0 1018 14V8.6A6.3 6.3 0 0021.4 10V7.2A4.4 4.4 0 0117 3z',
  linkedin: 'M6.5 8.5H4V20h2.5zM5.2 4a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM20 13.3c0-3-1.6-4.4-3.8-4.4a3.3 3.3 0 00-2.9 1.6V8.5H10.8V20h2.5v-6c0-1.6.8-2.4 2-2.4s1.7.8 1.7 2.4v6H20z',
  youtube: 'M21.6 7.2a2.5 2.5 0 00-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 002.4 7.2 26 26 0 002 12a26 26 0 00.4 4.8 2.5 2.5 0 001.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 001.8-1.8A26 26 0 0022 12a26 26 0 00-.4-4.8zM10 15V9l5.2 3z',
  whatsapp: 'M12 3a9 9 0 00-7.8 13.5L3 21l4.6-1.2A9 9 0 1012 3zm4.5 12.1c-.2.6-1.2 1.1-1.7 1.1a7 7 0 01-3.9-2.3 8.2 8.2 0 01-1.9-3.4 2.6 2.6 0 01.6-2.1 1 1 0 01.8-.3h.6c.2 0 .4 0 .5.4l.8 2c0 .2 0 .3-.1.5l-.6.8a6.4 6.4 0 002.8 2.7l.7-.7c.2-.2.4-.2.5-.1l1.9.9c.2.1.3.2.3.4z',
  snapchat: 'M12 3c3 0 4.6 2 4.6 4.8v1.6c.6.2 1.3-.6 1.9-.3.5.3.2 1-.5 1.4-.5.3-1.4.6-1.5 1 0 .3.7 1.7 2 2.9.5.4 1.1.7.9 1.1-.3.6-2.2.4-2.6 1.2-.2.4-.2 1-.7 1s-1.3-.4-2.1-.4-1.6.6-2 .6-.9-.5-2-.6c-.8 0-1.6.5-2.1.4-.5-.1-.5-.7-.7-1-.4-.9-2.3-.7-2.6-1.2-.2-.4.4-.8.9-1.2 1.3-1.1 2-2.5 2-2.8-.1-.4-1-.8-1.5-1-.7-.5-1-1.2-.5-1.5.6-.3 1.3.5 1.9.3V7.8C7.4 5 9 3 12 3z',
};

// Public landing page — all business data from the database:
// pricing plans (PricingPlan), contact info & branding (SiteSetting), social links (SocialLink).
export default async function LandingPage() {
  const { d, locale } = await getDict();
  const rtl = locale === 'ar';
  const [settings, branding, plansResult, allLinks] = await Promise.all([
    getSiteSettings(),
    getBrandingAssets(),
    getPublishedPlans(),
    prisma.socialLink.findMany({ where: { enabled: true }, orderBy: { position: 'asc' } }),
  ]);
  const socialLinks = allLinks.filter(l => !l.url.includes('966500000000'));
  const plans = plansResult.source === 'DB' ? plansResult.plans : [];

  const orgNameAr = settings['contact.companyName'] || 'سند';
  const orgNameEn = 'SNAD';

  const contact = {
    email: settings['contact.email'] || 'snad.ai.app@gmail.com',
    phone: (settings['contact.phone'] || '').replace(/^.*966500000000.*$/, ''),
    whatsapp: settings['contact.whatsapp'] || '',
    address: [settings['contact.address'], settings['contact.city'], settings['contact.country']].filter(Boolean).join(' — '),
    workingHours: settings['contact.workingHours'] || '',
    companyName: settings['contact.companyName'] || '',
  };

  return (
    <div className="min-h-screen bg-ink-50">
      {/* V4.1 §3 — SEO JSON-LD: Organization + WebSite */}
      <JsonLd
        data={[
          organizationLd({ ar: orgNameAr, en: orgNameEn }, SITE_URL),
          webSiteLd(orgNameAr, SITE_URL),
        ]}
      />
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-ink-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <BrandLogo height={40} priority src={branding['branding.logo.main']} />
            <span>
              <span className="block text-lg font-black leading-none text-ink-900">{d.common.appName}</span>
              <span className="block text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD</span>
            </span>
          </div>
          <nav className="hidden items-center gap-6 text-sm font-bold text-ink-700 md:flex" aria-label="Main">
            <a href="#modules" className="hover:text-sanad-600">{d.landing.featuresTitle}</a>
            <a href="#flow" className="hover:text-sanad-600">{d.landing.flowTitle.split('—')[0].trim()}</a>
            <a href="#pricing" className="hover:text-sanad-600">{d.landing.pricingTitle}</a>
          </nav>
          <div className="flex items-center gap-2">
            <LocaleSwitcherClient locale={locale as 'ar' | 'en'} className="chip" />
            <Link href="/login" className="btn-ghost btn-sm">{d.auth.goToLogin}</Link>
            <Link href="/store" className="btn-primary btn-sm">{d.nav.store}</Link>
          </div>
        </div>
      </header>

      {/* V4.1 fix — a11y: main landmark for the landing page */}
      <main>
      {/* Hero */}
      <section className="relative overflow-hidden bg-ink-900 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-40" aria-hidden
             style={{ background: 'radial-gradient(600px 300px at 80% 20%, rgba(43,138,117,.55), transparent), radial-gradient(500px 260px at 15% 80%, rgba(201,162,39,.25), transparent)' }} />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-20 md:grid-cols-2 md:items-center">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold text-sanad-200">
              <span className="h-2 w-2 animate-pulse rounded-full bg-sanad-300" aria-hidden />
              {d.landing.badge}
            </p>
            <h1 className="text-4xl font-black leading-tight md:text-5xl">{d.landing.heroTitle}</h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-white/75">{d.landing.heroSub}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/register" className="btn-primary btn-lg">{d.landing.heroCta}</Link>
              <a href="#flow" className="btn btn-lg border border-white/25 text-white hover:bg-white/10">{d.landing.heroSecondary}</a>
            </div>
            <dl className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[['30+', d.landing.stat1], ['2', d.landing.stat2], ['24/7', d.landing.stat3], ['99.9%', d.landing.stat4]].map(([v, l]) => (
                <div key={l} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3">
                  <dt className="num text-2xl font-black text-sanad-200">{v}</dt>
                  <dd className="mt-0.5 text-[11px] font-bold text-white/60">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          {/* Dashboard preview mock panel (visual only, clearly decorative) */}
          <div className="rounded-2xl border border-white/15 bg-white/5 p-4 shadow-2xl" aria-hidden>
            <div className="rounded-xl bg-white p-4 text-ink-800">
              <div className="flex items-center justify-between">
                <p className="text-xs font-black text-ink-900">{d.dashboard.title} — SNAD</p>
                <span className="badge-green">LIVE</span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[['+34%', rtl ? 'الطلبات' : 'Orders'], ['98%', rtl ? 'الرضا' : 'CSAT'], ['15m', rtl ? 'زمن الرد' : 'Response']].map(([v, l]) => (
                  <div key={l} className="rounded-lg bg-ink-50 py-2.5">
                    <p className="num text-lg font-black text-sanad-700">{v}</p>
                    <p className="text-[10px] font-bold text-ink-700">{l}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex h-24 items-end gap-1.5 rounded-lg bg-ink-50 p-2">
                {[40, 55, 35, 70, 60, 85, 75, 92, 65, 80, 95, 88].map((h, i) => (
                  <div key={i} className="flex-1 rounded-sm bg-sanad-500/80" style={{ height: `${h}%` }} />
                ))}
              </div>
              <div className="mt-3 space-y-1.5">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center gap-2 rounded-lg border border-ink-100 px-2.5 py-1.5">
                    <span className="h-2 w-2 rounded-full bg-sanad-500" />
                    <span className="h-2 flex-1 rounded bg-ink-100" />
                    <span className="h-2 w-8 rounded bg-ink-100" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7-stage flow */}
      <section id="flow" className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-center text-3xl font-black text-ink-900">{d.landing.flowTitle}</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-sm text-ink-700">{d.landing.flowSub}</p>
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FLOW.map((f, i) => (
            <li key={f} className="card-p relative">
              <span className="num absolute -top-3 end-4 flex h-8 w-8 items-center justify-center rounded-full bg-gold-500 text-sm font-black text-white" aria-hidden>{i + 1}</span>
              <h3 className="font-extrabold text-ink-900">{(d.landing as unknown as Record<string, string>)[f]}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-700">{(d.landing as unknown as Record<string, string>)[f + 'd']}</p>
            </li>
          ))}
          <li className="flex flex-col items-start justify-center rounded-xl border-2 border-dashed border-sanad-300 bg-sanad-50/50 p-5">
            <p className="text-sm font-black text-sanad-700">{rtl ? 'دورة مغلقة تعيد نفسها' : 'A closed loop that repeats'}</p>
            <p className="mt-1 text-xs text-ink-700">{rtl ? 'كل عميل محتفظ به يعود للاستقطاب بإحالات ومراجعات.' : 'Every retained customer feeds acquisition back with referrals.'}</p>
          </li>
        </ol>
      </section>

      {/* Modules */}
      <section id="modules" className="bg-white py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-center text-3xl font-black text-ink-900">{d.landing.featuresTitle}</h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-sm text-ink-700">{d.landing.featuresSub}</p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <div key={m.k} className="card-p flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sanad-50 text-sanad-600">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden><path d={m.icon} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </span>
                <div>
                  <h3 className="font-extrabold text-ink-900">{(d.landing as unknown as Record<string, string>)[`flow${MODULES.indexOf(m) + 1}`]}</h3>
                  <p className="mt-1 text-sm text-ink-700">{(d.landing as unknown as Record<string, string>)[`flow${MODULES.indexOf(m) + 1}d`]}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Why SNAD */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-center text-3xl font-black text-ink-900">{d.landing.whyTitle}</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-sm text-ink-700">{d.landing.whySub}</p>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {WHY.map((w) => (
            <div key={w} className="card-p">
              <h3 className="flex items-center gap-2 font-extrabold text-ink-900">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden className="text-gold-500"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" stroke="currentColor" strokeWidth="1.6"/><path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                {(d.landing as unknown as Record<string, string>)[w]}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-700">{(d.landing as unknown as Record<string, string>)[w + 'd']}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing — published plans from the database (single source of truth) */}
      <section id="pricing" className="bg-ink-900 py-16 text-white">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-center text-3xl font-black">{d.landing.pricingTitle}</h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-sm text-white/70">{d.landing.pricingSub}</p>
          {!plans.length && <p className="mt-5 text-center"><Link className="underline" href="/contact">{rtl ? 'اطلب عرض سعر' : 'Request pricing'}</Link></p>}
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {plans.map((p) => (
              <div key={p.key} className={`rounded-2xl border p-6 ${p.featured ? 'border-gold-500 bg-white/10 shadow-2xl' : 'border-white/15 bg-white/5'}`}>
                {(rtl ? p.badgeAr : p.badgeEn) ? <span className="badge-gold mb-3">★ {rtl ? p.badgeAr : p.badgeEn}</span> : null}
                <h3 className="text-lg font-black">{rtl ? p.nameAr : p.nameEn}</h3>
                <p className="mt-3"><span className="num text-4xl font-black">{num(p.finalPrice, locale)}</span> <span className="text-sm text-white/60">{p.currency} / {p.period === 'MONTHLY' ? d.landing.perMonth : ['YEARLY', 'ANNUAL'].includes(p.period) ? (rtl ? 'سنة' : 'year') : p.period}</span></p>
                <p className="mt-2 text-sm">{rtl ? 'السعر الأساسي قبل ضريبة القيمة المضافة. اطلب الإجمالي قبل الاتفاق.' : 'Base price excluding VAT. Request the total before agreeing.'}</p>
                <ul className="mt-5 space-y-2.5 text-sm text-white/80">
                  {(rtl ? p.featuresAr : p.featuresEn).map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden className="mt-0.5 shrink-0 text-sanad-300"><path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
                      {f}
                    </li>
                  ))}
                </ul>
                <Link href="/register" className={`mt-6 w-full ${p.featured ? 'btn-primary' : 'btn border border-white/25 text-white hover:bg-white/10'}`}>{d.landing.heroCta}</Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Contact — every message lands in the platform inbox + admin mailbox */}
      <section id="contact" className="bg-white py-16">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-5">
          <div className="md:col-span-2">
            <h2 className="text-3xl font-black text-ink-900">{d.landing.contactTitle}</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-700">{d.landing.contactSub}</p>
            <a
              href={`mailto:${contact.email}`}
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-sanad-200 bg-sanad-50 px-4 py-3 text-sm font-black text-sanad-700 hover:bg-sanad-100"
              dir="ltr"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M4 6h16v12H4zM4 7l8 6 8-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              {contact.email}
            </a>
            {contact.phone ? <p className="mt-3 text-sm font-bold text-ink-700" dir="ltr">{contact.phone}</p> : null}
            {contact.address ? <p className="mt-1 text-sm text-ink-700">{contact.address}</p> : null}
            {contact.workingHours ? <p className="mt-1 text-xs text-ink-700">{contact.workingHours}</p> : null}
            <p className="tiny-note mt-3">{d.common.paymentsOff} · {d.common.govHold}</p>
          </div>
          <div className="md:col-span-3">
            <ContactForm rtl={rtl} />
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 py-16 text-center">
        <h2 className="text-3xl font-black text-ink-900">{d.landing.ctaTitle}</h2>
        <p className="mx-auto mt-3 max-w-xl text-sm text-ink-700">{d.landing.ctaSub}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/register" className="btn-primary btn-lg">{d.auth.goToRegister}</Link>
          <Link href="/store" className="btn-ghost btn-lg">{d.nav.store}</Link>
        </div>
      </section>

      </main>

      <nav aria-label={rtl ? 'دليل سند' : 'SNAD guide'} className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-6 px-4 pb-8">
        {[
          ['/pricing', 'الباقات والأسعار', 'Plans and pricing'],
          ['/solutions', 'الحلول حسب النشاط', 'Industry solutions'],
          ['/ai-employees', 'الموظفون الرقميون', 'AI assistants'],
          ['/max-deals', 'العروض القصوى', 'MAX Deals'],
          ['/faq', 'الأسئلة الشائعة', 'FAQ'],
          ['/contact', 'تواصل معنا', 'Contact us'],
        ].map(([href, ar, en]) => (
          <Link key={href} href={href} className="py-3 font-bold text-sanad-700 hover:underline">{rtl ? ar : en}</Link>
        ))}
      </nav>
      <footer className="border-t border-ink-100 bg-white py-8">
        <div className="mx-auto max-w-6xl px-4 text-center">
          <div className="flex justify-center"><BrandLogo height={44} src={branding['branding.logo.main']} /></div>
          <p className="mt-3 text-sm font-black text-ink-900">{d.common.appName} — {d.common.appNameLatin}</p>
          <a href={`mailto:${contact.email}`} className="mt-1 inline-block text-xs font-bold text-sanad-600" dir="ltr">{contact.email}</a>
          {contact.companyName ? <p className="mt-2 text-xs font-bold text-ink-700">{contact.companyName}</p> : null}
          {/* Social links — managed in Admin → Social Media */}
          {socialLinks.length > 0 ? (
            <div className="mt-4 flex justify-center gap-3">
              {socialLinks.map((l) => (
                <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" aria-label={l.label ?? l.platform}
                   className="flex h-10 w-10 items-center justify-center rounded-full border border-ink-100 text-ink-700 transition hover:border-sanad-400 hover:text-sanad-600"
                   title={l.label ?? l.platform}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d={SOCIAL_ICONS[l.platform] ?? SOCIAL_ICONS.x} />
                  </svg>
                </a>
              ))}
            </div>
          ) : null}
          <p className="tiny-note mt-3">© {new Date().getFullYear()} {d.landing.footerRights}</p>
          <p className="tiny-note mt-1">{d.landing.footerDemo}</p>
        </div>
      </footer>
    </div>
  );
}

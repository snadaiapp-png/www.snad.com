import Link from 'next/link';
import { getDict } from '@/lib/locale-server';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';
import ContactForm from '@/components/modules/contact-form';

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

export default async function LandingPage() {
  const { d, locale } = await getDict();
  const rtl = locale === 'ar';

  return (
    <div className="min-h-screen bg-ink-50">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-ink-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <BrandLogo height={40} priority />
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
                    <p className="text-[10px] font-bold text-ink-700/60">{l}</p>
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
        <p className="mx-auto mt-3 max-w-2xl text-center text-sm text-ink-700/70">{d.landing.flowSub}</p>
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FLOW.map((f, i) => (
            <li key={f} className="card-p relative">
              <span className="num absolute -top-3 end-4 flex h-8 w-8 items-center justify-center rounded-full bg-gold-500 text-sm font-black text-white" aria-hidden>{i + 1}</span>
              <h3 className="font-extrabold text-ink-900">{(d.landing as unknown as Record<string, string>)[f]}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-700/70">{(d.landing as unknown as Record<string, string>)[f + 'd']}</p>
            </li>
          ))}
          <li className="flex flex-col items-start justify-center rounded-xl border-2 border-dashed border-sanad-300 bg-sanad-50/50 p-5">
            <p className="text-sm font-black text-sanad-700">{rtl ? 'دورة مغلقة تعيد نفسها' : 'A closed loop that repeats'}</p>
            <p className="mt-1 text-xs text-ink-700/70">{rtl ? 'كل عميل محتفظ به يعود للاستقطاب بإحالات ومراجعات.' : 'Every retained customer feeds acquisition back with referrals.'}</p>
          </li>
        </ol>
      </section>

      {/* Modules */}
      <section id="modules" className="bg-white py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-center text-3xl font-black text-ink-900">{d.landing.featuresTitle}</h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-sm text-ink-700/70">{d.landing.featuresSub}</p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <div key={m.k} className="card-p flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sanad-50 text-sanad-600">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden><path d={m.icon} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </span>
                <div>
                  <h3 className="font-extrabold text-ink-900">{(d.landing as unknown as Record<string, string>)[`flow${MODULES.indexOf(m) + 1}`]}</h3>
                  <p className="mt-1 text-sm text-ink-700/70">{(d.landing as unknown as Record<string, string>)[`flow${MODULES.indexOf(m) + 1}d`]}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Why SNAD */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-center text-3xl font-black text-ink-900">{d.landing.whyTitle}</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-sm text-ink-700/70">{d.landing.whySub}</p>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {WHY.map((w) => (
            <div key={w} className="card-p">
              <h3 className="flex items-center gap-2 font-extrabold text-ink-900">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden className="text-gold-500"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" stroke="currentColor" strokeWidth="1.6"/><path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                {(d.landing as unknown as Record<string, string>)[w]}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-700/70">{(d.landing as unknown as Record<string, string>)[w + 'd']}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="bg-ink-900 py-16 text-white">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-center text-3xl font-black">{d.landing.pricingTitle}</h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-sm text-white/70">{d.landing.pricingSub}</p>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {[
              { name: d.landing.plan1, price: '799', features: [d.landing.planF1, d.landing.planF2], hot: false },
              { name: d.landing.plan2, price: '1,150', features: [d.landing.planF3, d.landing.planF4], hot: true },
              { name: d.landing.plan3, price: '2,050', features: [d.landing.planF5, d.landing.planF6], hot: false },
            ].map((p) => (
              <div key={p.name} className={`rounded-2xl border p-6 ${p.hot ? 'border-gold-500 bg-white/10 shadow-2xl' : 'border-white/15 bg-white/5'}`}>
                {p.hot ? <span className="badge-gold mb-3">★ {rtl ? 'الأكثر اختيارًا' : 'Most popular'}</span> : null}
                <h3 className="text-lg font-black">{p.name}</h3>
                <p className="mt-3"><span className="num text-4xl font-black">{p.price}</span> <span className="text-sm text-white/60">{d.common.currency} / {d.landing.perMonth}</span></p>
                <ul className="mt-5 space-y-2.5 text-sm text-white/80">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden className="mt-0.5 shrink-0 text-sanad-300"><path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
                      {f}
                    </li>
                  ))}
                </ul>
                <Link href="/register" className={`mt-6 w-full ${p.hot ? 'btn-primary' : 'btn border border-white/25 text-white hover:bg-white/10'}`}>{d.landing.heroCta}</Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Contact — every message lands in the platform inbox + support mailbox */}
      <section id="contact" className="bg-white py-16">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-5">
          <div className="md:col-span-2">
            <h2 className="text-3xl font-black text-ink-900">{d.landing.contactTitle}</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-700/70">{d.landing.contactSub}</p>
            <a
              href={`mailto:${d.common.supportEmail}`}
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-sanad-200 bg-sanad-50 px-4 py-3 text-sm font-black text-sanad-700 hover:bg-sanad-100"
              dir="ltr"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M4 6h16v12H4zM4 7l8 6 8-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              {d.common.supportEmail}
            </a>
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
        <p className="mx-auto mt-3 max-w-xl text-sm text-ink-700/70">{d.landing.ctaSub}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/register" className="btn-primary btn-lg">{d.auth.goToRegister}</Link>
          <Link href="/store" className="btn-ghost btn-lg">{d.nav.store}</Link>
        </div>
      </section>

      <footer className="border-t border-ink-100 bg-white py-8">
        <div className="mx-auto max-w-6xl px-4 text-center">
          <div className="flex justify-center"><BrandLogo height={44} /></div>
          <p className="mt-3 text-sm font-black text-ink-900">{d.common.appName} — {d.common.appNameLatin}</p>
          <a href={`mailto:${d.common.supportEmail}`} className="mt-1 inline-block text-xs font-bold text-sanad-600" dir="ltr">{d.common.supportEmail}</a>
          <p className="tiny-note mt-2">© {new Date().getFullYear()} {d.landing.footerRights}</p>
          <p className="tiny-note mt-1">{d.landing.footerDemo}</p>
        </div>
      </footer>
    </div>
  );
}

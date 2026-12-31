'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { num } from '@/lib/format';
import { EmptyState, ErrorState, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';
import Countdown from './commerce/countdown';
import StoreAssistant from './commerce/store-assistant';
import SmartRequest from './commerce/smart-request';
import { useAppearanceStyle } from './commerce/appearance-style';

export type ProductCard = {
  id: string; slug: string; sku: string; nameAr: string; nameEn: string;
  shortDescAr: string | null; shortDescEn: string | null;
  basePrice: number; effectivePrice: number; savings: number; savingsPct: number;
  offerEndsAt: string | null; offerNameAr: string | null; offerNameEn: string | null;
  currency: string; image: string | null; stock: number;
  availability: string; productType: string; featured: boolean; quoteOnly: boolean;
  ratingAvg: number | null; ratingCount: number;
  categoryNameAr: string | null; categoryNameEn: string | null;
};

type Catalog = {
  store: { nameAr: string; nameEn: string; currency: string; taxRate: number; slug: string };
  categories: { id: string; slug: string; nameAr: string; nameEn: string }[];
  collections: { id: string; slug: string; nameAr: string; nameEn: string }[];
  products: ProductCard[];
  total: number; page: number; pages: number; pageSize: number;
};

type StoreSettings = {
  settings: { paymentsMode: string; whatsappNumber: string; defaultCurrency: string; termsVersion: number };
  paymentMethods: { id: string; nameAr: string; nameEn: string; status: string; kind: string; blocker: string | null }[];
  currencies: { code: string; nameAr: string; nameEn: string; symbol: string; isBase: boolean; source: string; provenance: string; provenanceEn: string; updatedAt: string }[];
  appearance: { tokens: Record<string, string>; hero: { titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; visible: boolean }; banners: { id: string; titleAr: string; titleEn: string; href: string; visible: boolean }[]; sections: { id: string; label: string; visible: boolean }[] } | null;
};

const AVAIL_LABEL: Record<string, { ar: string; en: string }> = {
  IN_STOCK: { ar: 'متوفر', en: 'In stock' },
  OUT_OF_STOCK: { ar: 'غير متوفر', en: 'Out of stock' },
  PRE_ORDER: { ar: 'طلب مسبق', en: 'Pre-order' },
  DISCONTINUED: { ar: 'متوقف', en: 'Discontinued' },
};

export function priceDisplay(card: { basePrice: number; effectivePrice: number; savings: number; savingsPct: number }, symbol: string) {
  const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);
  return { main: `${f(card.effectivePrice)} ${symbol}`, was: card.savings > 0 ? `${f(card.basePrice)} ${symbol}` : null, save: card.savings > 0 ? `-${f(card.savingsPct)}%` : null };
}

export default function StorefrontClient({ d, locale, slug, demoData }: { d: Dict; locale: string; slug: string; demoData: boolean }) {
  const router = useRouter();
  const rtl = locale === 'ar';
  const [data, setData] = useState<Catalog | null>(null);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [suggestions, setSuggestions] = useState<{ slug: string; label: string; labelEn: string }[]>([]);
  const [category, setCategory] = useState('');
  const [collection, setCollection] = useState('');
  const [sort, setSort] = useState('featured');
  const [onlyOffers, setOnlyOffers] = useState(false);
  const [maxPrice, setMaxPrice] = useState('');
  const [availability, setAvailability] = useState('');
  const [productType, setType] = useState('');
  const [page, setPage] = useState(1);
  const [cartCount, setCartCount] = useState(0);
  const [currency, setCurrency] = useState('SAR');
  const [country, setCountry] = useState('SA');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const style = useAppearanceStyle(settings?.appearance?.tokens);

  const symbol = settings?.currencies.find((c) => c.code === currency)?.symbol ?? 'ر.س';

  const load = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams({ slug, sort, page: String(page) });
      if (q) params.set('q', q);
      if (category) params.set('category', category);
      if (collection) params.set('collection', collection);
      if (onlyOffers) params.set('offers', '1');
      if (maxPrice) params.set('maxPrice', maxPrice);
      if (availability) params.set('availability', availability);
      if (productType) params.set('type', productType);
      const res = await apiFetch<Catalog & { storeClosed?: boolean }>(`/api/v1/store/catalog?${params}`);
      if (res.storeClosed) { setClosed(true); return; }
      setData(res);
      // settings in the SAME round as the catalog so the currency select does
      // not shift the header after content renders (CLS, ORDER 17-R2 §5)
      apiFetch<StoreSettings>(`/api/v1/store/settings?slug=${slug}`).then(setSettings).catch(() => {});
      const cart = await apiFetch<{ items: unknown[] }>(`/api/v1/store/cart?slug=${slug}&currency=${currency}`);
      setCartCount(cart.items.length);
    } catch (e) {
      setError(errCode(e) === 'STORE_NOT_AVAILABLE' ? d.store.storeClosed : d.errors.network);
    }
  }, [d, slug, q, category, collection, sort, onlyOffers, maxPrice, availability, productType, page, currency]);

  useEffect(() => { load(); }, [load]);

  // Search suggestions (debounced)
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!q || q.length < 2) { setSuggestions([]); return; }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await apiFetch<{ suggestions: { slug: string; label: string; labelEn: string }[] }>(`/api/v1/store/search?slug=${slug}&q=${encodeURIComponent(q)}`);
        setSuggestions(res.suggestions);
      } catch { setSuggestions([]); }
    }, 250);
  }, [q, slug]);

  async function addToCart(p: ProductCard) {
    try {
      await apiFetch('/api/v1/store/cart', { method: 'POST', body: JSON.stringify({ slug, productId: p.id, qty: 1 }) });
      setCartCount((c) => c + 1);
      toast(d.store.qtyAdded);
    } catch (e) {
      toast(errCode(e) === 'STOCK_INSUFFICIENT' ? d.store.outOfStock : errCode(e), 'err');
    }
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4">
        <ToastHost />
        <div className="card max-w-md"><ErrorState message={error} /></div>
        <Link href="/" className="link mt-4">{d.errors.goHome}</Link>
      </div>
    );
  }

  const sections = new Set((settings?.appearance?.sections ?? []).filter((s) => s.visible).map((s) => s.id));
  const banners = (settings?.appearance?.banners ?? []).filter((b) => b.visible);
  const hero = settings?.appearance?.hero;
  const paymentsOff = settings?.settings.paymentsMode !== 'ON';

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'} style={style as React.CSSProperties}>
      <ToastHost />
      <style>{`@keyframes cd-pulse{0%,100%{opacity:1}50%{opacity:.55}}`}</style>
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2">
          <Link href="/store" className="flex items-center gap-2.5">
            <BrandLogo height={40} priority />
            <span>
              <span className="block text-base font-black leading-none text-ink-900">{rtl ? data?.store.nameAr ?? '' : data?.store.nameEn ?? ''}</span>
              <span className="block text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD STORE</span>
            </span>
          </Link>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <select aria-label={rtl ? 'العملة' : 'Currency'} className="chip cursor-pointer" value={currency} onChange={(e) => { setCurrency(e.target.value); toast(rtl ? `عملة العرض: ${e.target.value} — التسوية بالريال` : `Display currency: ${e.target.value} — settlement SAR`); }}>
              {(settings?.currencies ?? [{ code: 'SAR', nameAr: 'ريال سعودي', nameEn: 'Saudi Riyal' }]).map((c) => (
                <option key={c.code} value={c.code}>{rtl ? c.nameAr : c.nameEn} ({c.code})</option>
              ))}
            </select>
            <select aria-label={rtl ? 'الدولة' : 'Country'} className="chip cursor-pointer" value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="SA">🇸🇦 {rtl ? 'السعودية' : 'Saudi Arabia'}</option>
              <option value="AE">🇦🇪 UAE</option>
              <option value="KW">🇰🇼 {rtl ? 'الكويت' : 'Kuwait'}</option>
              <option value="QA">🇶🇦 {rtl ? 'قطر' : 'Qatar'}</option>
              <option value="OM">🇴🇲 {rtl ? 'عمان' : 'Oman'}</option>
              <option value="BH">🇧🇭 {rtl ? 'البحرين' : 'Bahrain'}</option>
              <option value="GB">🇬🇧 UK</option>
              <option value="US">🇺🇸 US</option>
            </select>
            <LocaleSwitcherClient locale={rtl ? 'ar' : 'en'} className="chip" />
            <button className="btn-ghost btn-sm" onClick={() => router.push('/cart')} aria-label={d.store.cart}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M3 4h2l2.6 12.4A2 2 0 009.6 18h8.8a2 2 0 002-1.6L21 8H6M10 21a1 1 0 100-2 1 1 0 000 2zm7 0a1 1 0 100-2 1 1 0 000 2z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
              {d.store.cart}
              {cartCount > 0 ? <span className="num badge-red ms-1">{num(cartCount, locale)}</span> : null}
            </button>
          </div>
        </div>
      </header>

      {!data ? (
        // ORDER 17-R2 §5: skeleton mirrors the final page structure (hero +
        // banners + filters + 3x3 card grid with reserved aspect) so the
        // catalog swap no longer reflows the page (CLS 0.309 -> ~0 target).
        <main className="mx-auto max-w-6xl px-4 py-6" aria-busy="true" aria-live="polite">
          <div className="h-44 rounded-2xl bg-ink-100" />
          <div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="h-14 rounded-xl bg-ink-100" /><div className="h-14 rounded-xl bg-ink-100" /></div>
          <div className="card mt-6 h-24 p-4" />
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => <div key={`f${i}`} className="h-10 rounded-xl bg-ink-100" />)}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 12 }, (_, i) => <div key={`c${i}`} className="card overflow-hidden"><div className="aspect-[4/3] bg-ink-100" /><div className="space-y-2 p-4"><div className="h-4 w-3/4 rounded bg-ink-100" /><div className="h-3 w-1/2 rounded bg-ink-100" /></div></div>)}
          </div>
        </main>
      ) : (
        <main className="mx-auto max-w-6xl px-4 py-6">
          {/* Hero (appearance-driven §2) */}
          {sections.has('hero') && hero?.visible && (
            <section className="rounded-2xl px-6 py-10 text-white shadow" style={{ background: 'linear-gradient(135deg, var(--store-hero-bg, #0f172a), var(--store-primary, #0f766e))', color: 'var(--store-hero-text, #ffffff)' }}>
              <h1 className="text-2xl font-black sm:text-3xl">{rtl ? hero.titleAr : hero.titleEn}</h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed opacity-80">{rtl ? hero.bodyAr : hero.bodyEn}</p>
            </section>
          )}

          {/* Promotional banners (real offers only) */}
          {sections.has('banners') && banners.length > 0 && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {banners.map((b) => (
                <Link key={b.id} href={b.href} className="card flex items-center justify-between px-4 py-3 transition hover:shadow-md">
                  <span className="text-sm font-bold text-ink-900">{rtl ? b.titleAr : b.titleEn}</span>
                  <Badge tone="red">{rtl ? 'عرض' : 'Offer'}</Badge>
                </Link>
              ))}
            </div>
          )}

          {/* Search + filters (§8) */}
          <section className="card mt-6 p-4">
            <div className="relative">
              <input
                id="sq" className="input" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }}
                placeholder={rtl ? 'ابحث بالاسم أو SKU أو الوصف — عربي/إنجليزي' : 'Search name, SKU, description — AR/EN'}
                aria-label={d.common.search}
              />
              {suggestions.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-ink-100 bg-white shadow-lg">
                  {suggestions.map((s) => (
                    <li key={s.slug}>
                      <Link href={`/store/${s.slug}`} className="block px-3 py-2 text-sm hover:bg-ink-50" onClick={() => setSuggestions([])}>
                        {rtl ? s.label : s.labelEn}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <select className="select" aria-label={rtl ? 'التصنيف' : 'Category'} value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
                <option value="">{rtl ? 'كل التصنيفات' : 'All categories'}</option>
                {data.categories.map((c) => <option key={c.id} value={c.slug}>{rtl ? c.nameAr : c.nameEn}</option>)}
              </select>
              <select className="select" aria-label={rtl ? 'المجموعة' : 'Collection'} value={collection} onChange={(e) => { setCollection(e.target.value); setPage(1); }}>
                <option value="">{rtl ? 'كل المجموعات' : 'All collections'}</option>
                {data.collections.map((c) => <option key={c.id} value={c.slug}>{rtl ? c.nameAr : c.nameEn}</option>)}
              </select>
              <select className="select" aria-label={rtl ? 'الترتيب' : 'Sort'} value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="featured">{rtl ? 'المميزة' : 'Featured'}</option>
                <option value="price_asc">{rtl ? 'الأرخص أولًا' : 'Price ↑'}</option>
                <option value="price_desc">{rtl ? 'الأغلى أولًا' : 'Price ↓'}</option>
                <option value="rating">{rtl ? 'الأعلى تقييمًا' : 'Top rated'}</option>
                <option value="newest">{rtl ? 'الأحدث' : 'Newest'}</option>
              </select>
              <select className="select" aria-label={rtl ? 'التوفر' : 'Availability'} value={availability} onChange={(e) => { setAvailability(e.target.value); setPage(1); }}>
                <option value="">{rtl ? 'كل حالات التوفر' : 'Any availability'}</option>
                <option value="IN_STOCK">{rtl ? 'متوفر' : 'In stock'}</option>
                <option value="PRE_ORDER">{rtl ? 'طلب مسبق' : 'Pre-order'}</option>
              </select>
              <select className="select" aria-label={rtl ? 'النوع' : 'Product type'} value={productType} onChange={(e) => { setType(e.target.value); setPage(1); }}>
                <option value="">{rtl ? 'كل الأنواع' : 'All types'}</option>
                <option value="HARDWARE">{rtl ? 'أجهزة' : 'Hardware'}</option>
                <option value="SOFTWARE">{rtl ? 'برمجيات' : 'Software'}</option>
                <option value="SERVICE">{rtl ? 'خدمات' : 'Services'}</option>
              </select>
              <div className="flex items-center gap-2">
                <input className="input" inputMode="numeric" placeholder={rtl ? 'أقصى سعر' : 'Max price'} value={maxPrice} onChange={(e) => { setMaxPrice(e.target.value.replace(/[^\d]/g, '')); setPage(1); }} aria-label={rtl ? 'أقصى سعر' : 'Max price'} />
                <label className="flex cursor-pointer items-center gap-1 whitespace-nowrap text-xs font-bold">
                  <input type="checkbox" checked={onlyOffers} onChange={(e) => { setOnlyOffers(e.target.checked); setPage(1); }} />
                  {rtl ? 'عروض فقط' : 'Offers'}
                </label>
              </div>
            </div>
          </section>

          {/* Results */}
          <div className="mt-4 flex items-center justify-between">
            <p className="tiny-note">{rtl ? `${num(data.total, locale)} نتيجة` : `${num(data.total, locale)} results`}</p>
            {q ? <button className="chip" onClick={() => { setQ(''); setSuggestions([]); }}>{d.common.reset}</button> : null}
          </div>
          {data.products.length === 0 ? (
            <div className="card mt-4"><EmptyState title={d.store.noProducts} /></div>
          ) : (
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.products.map((p) => {
                const pd = priceDisplay(p, symbol);
                const av = AVAIL_LABEL[p.availability] ?? AVAIL_LABEL.IN_STOCK;
                return (
                  <li key={p.id} className="card flex flex-col overflow-hidden p-0">
                    <Link href={`/store/${p.slug}`} className="block relative aspect-[4/3] bg-ink-50">
                      {p.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.image} alt={rtl ? p.nameAr : p.nameEn} loading="lazy" className="h-full w-full object-cover" width="400" height="300" />
                      ) : null}
                      {pd.save ? (
                        <span className="absolute top-2 end-2 rounded-full px-2 py-0.5 text-xs font-black text-white" style={{ background: 'var(--store-offer, #dc2626)' }}>{pd.save}</span>
                      ) : null}
                    </Link>
                    <div className="flex flex-1 flex-col p-4">
                      <Link href={`/store/${p.slug}`} className="font-extrabold leading-snug text-ink-900 hover:text-sanad-700">{rtl ? p.nameAr : p.nameEn}</Link>
                      <p className="mt-1 flex-1 text-xs leading-relaxed text-ink-700 line-clamp-2">{rtl ? p.shortDescAr : p.shortDescEn}</p>
                      {p.ratingAvg != null && p.ratingCount > 0 && (
                        <p className="tiny-note mt-1">★ {p.ratingAvg} ({p.ratingCount})</p>
                      )}
                      <div className="mt-2 flex items-baseline gap-2">
                        <span className="num text-lg font-black" style={{ color: 'var(--store-primary, #0f766e)' }}>{pd.main}</span>
                        {pd.was ? <span className="num text-xs text-ink-400 line-through">{pd.was}</span> : null}
                      </div>
                      {p.offerEndsAt && (
                        <Countdown endsAt={p.offerEndsAt} rtl={rtl} compact className="mt-1" />
                      )}
                      <p className="tiny-note mt-1">{av[rtl ? 'ar' : 'en']}{p.stock > 0 && p.availability === 'IN_STOCK' ? ` (${num(p.stock, locale)})` : ''}</p>
                      <div className="mt-3 flex gap-2">
                        {p.quoteOnly || paymentsOff ? (
                          <Link href={`/store/${p.slug}#quote`} className="btn-outline btn-sm flex-1 text-center">{rtl ? 'اطلب عرض سعر' : 'Request quote'}</Link>
                        ) : null}
                        {!p.quoteOnly && p.availability !== 'OUT_OF_STOCK' && p.availability !== 'DISCONTINUED' && (
                          <button className="btn-primary btn-sm flex-1" style={{ background: 'var(--store-button, #0f766e)' }} onClick={() => addToCart(p)}>{d.store.addToCart}</button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Pagination */}
          {data.pages > 1 && (
            <nav className="mt-6 flex items-center justify-center gap-2" aria-label="pagination">
              <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((x) => Math.max(1, x - 1))}>{d.common.prev}</button>
              <span className="num text-xs font-bold">{num(page, locale)} / {num(data.pages, locale)}</span>
              <button className="btn-ghost btn-sm" disabled={page >= data.pages} onClick={() => setPage((x) => Math.min(data.pages, x + 1))}>{d.common.next}</button>
            </nav>
          )}

          {/* Smart Request (§32) */}
          <SmartRequest slug={slug} rtl={rtl} onOpenQuote={() => setAssistantOpen(false)} />

          {/* Currency disclosure (§12) — honest provenance */}
          <div className="card mt-8 p-4">
            <p className="text-sm font-black text-ink-900">{rtl ? 'العملة والتسوية' : 'Currency & settlement'}</p>
            <ul className="mt-2 space-y-1">
              {(settings?.currencies ?? []).map((c) => (
                <li key={c.code} className="tiny-note flex flex-wrap justify-between gap-2">
                  <span>{rtl ? c.nameAr : c.nameEn} ({c.code}) {c.isBase ? (rtl ? '— عملة التسوية' : '— settlement') : ''}</span>
                  <span dir="auto">{rtl ? c.provenance : c.provenanceEn}</span>
                </li>
              ))}
            </ul>
          </div>
        </main>
      )}

      <footer className="mt-10 border-t border-ink-100 bg-white py-6">
        <div className="mx-auto max-w-6xl px-4 text-center">
          {/* V4.1 recovery FIX-01 — demo-data disclosure in the store footer.
              Rendered only when the environment is actually serving seeded demo
              data (server-computed signal in app/store/page.tsx, mirroring the
              prisma/seed.mjs guard). A production environment with real
              commercial data never shows this notice. */}
          {demoData ? <p className="tiny-note">{d.common.demoDataWarning}</p> : null}
          <p className="tiny-note mt-1">{d.common.paymentsOff}</p>
          <p className="tiny-note mt-1">{rtl ? 'الأسعار بالريال السعودي (SAR) — عملة التسوية. عرض العملات الأخرى تقديري للاسترشاد.' : 'Prices settle in SAR. Other currencies are indicative conversions.'}</p>
          <p className="tiny-note mt-1">{rtl ? 'نستخدم تتبعًا مجهولًا بالحد الأدنى لتحسين المتجر (بدون بيانات شخصية).' : 'Minimal anonymous tracking powers store analytics (no personal data).'}</p>
          <a href={`mailto:${d.common.supportEmail}`} className="mt-2 inline-block text-xs font-bold text-sanad-600" dir="ltr">{d.common.supportEmail}</a>
        </div>
      </footer>

      {/* Floating assistant (§31) */}
      <button
        onClick={() => setAssistantOpen((v) => !v)}
        className="fixed bottom-4 end-4 z-40 rounded-full px-4 py-3 text-sm font-black text-white shadow-lg"
        style={{ background: 'var(--store-primary, #0f766e)' }}
        aria-expanded={assistantOpen}
      >
        {assistantOpen ? (rtl ? 'إغلاق' : 'Close') : (rtl ? 'المساعد الذكي' : 'Assistant')}
      </button>
      {assistantOpen && (
        <StoreAssistant slug={slug} rtl={rtl} country={country} onClose={() => setAssistantOpen(false)} />
      )}
    </div>
  );
}

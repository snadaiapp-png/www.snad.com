'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch, errCode } from '@/lib/client/api';
import { num } from '@/lib/format';
import { Badge, EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';
import Countdown from './countdown';
import QuoteRequestModal from './quote-request-modal';
import type { ProductCard } from '../storefront';

type ProductDetail = {
  product: {
    id: string; slug: string; sku: string; nameAr: string; nameEn: string;
    shortDescAr: string | null; shortDescEn: string | null;
    fullDescAr: string | null; fullDescEn: string | null;
    problemAr: string | null; problemEn: string | null;
    targetCustomerAr: string | null; targetCustomerEn: string | null;
    featuresAr: string[]; featuresEn: string[];
    specs: { labelAr: string; labelEn: string; valueAr: string; valueEn: string }[];
    requirementsAr: string | null; requirementsEn: string | null;
    price: { basePrice: number; effectivePrice: number; savings: number; savingsPct: number; vatRate: number; offerEndsAt: string | null; serverTime: string; appliedOffer: { nameAr: string; nameEn: string; termsAr: string | null; termsEn: string | null } | null };
    stock: number; availability: string; productType: string;
    licenseType: string | null; subscriptionPeriod: string | null;
    terms: Record<string, string | number | null>;
    customerNotesEnabled: boolean; quoteOnly: boolean;
    images: { url: string; alt: string; isMain: boolean }[];
    videos: { id: string; provider: string; url: string; posterUrl: string | null; title: string | null; caption: string | null }[];
    trainingOptions: { id: string; nameAr: string; nameEn: string; descAr: string | null; descEn: string | null; durationHours: number | null; price: number; deliveryMethod: string; availability: string | null; schedulingNote: string | null }[];
    reviews: { authorName: string; rating: number; body: string; verified: boolean; createdAt: string }[];
    ratingAvg: number | null;
    deliveryEstimateAr: string | null; deliveryEstimateEn: string | null;
    seo: { title: string; description: string | null };
  };
  related: { card: ProductCard; reason: string }[];
  paymentsMode: string;
  rfqEnabled?: boolean;
  paymentMethods: { id: string; nameAr: string; nameEn: string; status: string; kind: string }[];
};

const REASON_LABEL: Record<string, { ar: string; en: string }> = {
  RELATED: { ar: 'منتجات مشابهة', en: 'Similar products' },
  COMPLEMENTARY: { ar: 'منتجات مكملة', en: 'Complementary products' },
};

export default function ProductView({ productSlug, storeSlug }: { productSlug: string; storeSlug: string }) {
  const [data, setData] = useState<ProductDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imgIdx, setImgIdx] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [qty, setQty] = useState(1);
  const [trainingId, setTrainingId] = useState<string>('');
  const [tab, setTab] = useState<'desc' | 'specs' | 'terms' | 'training' | 'reviews'>('desc');
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [wish, setWish] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const [locale, setLocale] = useState<'ar' | 'en'>('ar');
  const rtl = locale === 'ar';

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await apiFetch<ProductDetail>(`/api/v1/store/products/${productSlug}?slug=${storeSlug}`));
    } catch (e) {
      setError(errCode(e));
    }
  }, [productSlug, storeSlug]);

  useEffect(() => { load(); }, [load]);

  const p = data?.product;
  const canQuote = Boolean(p) && data?.rfqEnabled !== false;
  useEffect(() => {
    if (!canQuote) {
      setQuoteOpen(false);
      return;
    }
    const syncQuote = () => setQuoteOpen(window.location.hash === '#quote');
    syncQuote();
    window.addEventListener('hashchange', syncQuote);
    return () => window.removeEventListener('hashchange', syncQuote);
  }, [canQuote, productSlug]);

  function closeQuote() {
    setQuoteOpen(false);
    if (window.location.hash === '#quote') {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }
  const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);
  const symbol = 'ر.س';

  async function addToCart() {
    if (!p) return;
    try {
      await apiFetch('/api/v1/store/cart', { method: 'POST', body: JSON.stringify({ slug: storeSlug, productId: p.id, qty, trainingOptionId: trainingId || null }) });
      toast(rtl ? 'أضيف إلى السلة' : 'Added to cart');
    } catch (e) {
      toast(errCode(e) === 'STOCK_INSUFFICIENT' ? (rtl ? 'الكمية غير متوفرة' : 'Insufficient stock') : errCode(e), 'err');
    }
  }

  async function toggleWish() {
    if (!p) return;
    try {
      if (wish) { await apiFetch(`/api/v1/store/wishlist?slug=${storeSlug}&productId=${p.id}`, { method: 'DELETE' }); setWish(false); }
      else { await apiFetch('/api/v1/store/wishlist', { method: 'POST', body: JSON.stringify({ slug: storeSlug, productId: p.id }) }); setWish(true); toast(rtl ? 'أضيف للمفضلة' : 'Added to wishlist'); }
    } catch { toast(rtl ? 'تعذر التنفيذ' : 'Action failed', 'err'); }
  }

  const tabs = [
    { id: 'desc' as const, ar: 'الوصف', en: 'Description' },
    { id: 'specs' as const, ar: 'المواصفات', en: 'Specifications' },
    { id: 'terms' as const, ar: 'الشروط والضمان', en: 'Terms & warranty' },
    { id: 'training' as const, ar: 'التدريب', en: 'Training' },
    { id: 'reviews' as const, ar: `التقييمات الموثقة`, en: 'Verified reviews' },
  ];

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link href="/store" className="flex items-center gap-2.5">
            <BrandLogo height={40} priority />
            <span className="text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD STORE</span>
          </Link>
          <div className="flex items-center gap-2">
            <LocaleSwitcherClient locale={rtl ? 'ar' : 'en'} className="chip" />
            <Link href="/cart" className="btn-ghost btn-sm">{rtl ? 'السلة' : 'Cart'}</Link>
          </div>
        </div>
      </header>

      {error ? (
        <main className="mx-auto max-w-3xl px-4 py-16"><div className="card"><ErrorState message={error} /></div><Link href="/store" className="link mt-4">{rtl ? 'رجوع للمتجر' : 'Back to store'}</Link></main>
      ) : !data ? (
        <main className="mx-auto max-w-6xl px-4 py-10"><TableSkeleton rows={5} cols={3} /></main>
      ) : (
        <main className="mx-auto max-w-6xl px-4 py-6">
          <nav className="tiny-note mb-3 flex gap-1" aria-label="breadcrumb">
            <Link href="/store" className="link">{rtl ? 'المتجر' : 'Store'}</Link>
            <span>/</span>
            <span>{rtl ? p!.nameAr : p!.nameEn}</span>
          </nav>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Gallery (§4): thumbs + zoom + fullscreen + swipe */}
            <section aria-label={rtl ? 'معرض الصور' : 'Product gallery'}>
              <div
                className="relative aspect-[4/3] cursor-zoom-in overflow-hidden rounded-2xl border border-ink-100 bg-white"
                onClick={() => setZoom(true)}
                onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
                onTouchEnd={(e) => {
                  if (touchStartX.current == null) return;
                  const dx = e.changedTouches[0].clientX - touchStartX.current;
                  if (Math.abs(dx) > 40) setImgIdx((i) => Math.min(p!.images.length - 1, Math.max(0, i + (dx < 0 ? 1 : -1))));
                  touchStartX.current = null;
                }}
              >
                {p!.images[imgIdx] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p!.images[imgIdx].url} alt={p!.images[imgIdx].alt || (rtl ? p!.nameAr : p!.nameEn)} loading={imgIdx === 0 ? 'eager' : 'lazy'} className="h-full w-full object-cover" width="800" height="600" />
                )}
                <span className="absolute bottom-2 end-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white">{num(imgIdx + 1, 'en')}/{num(p!.images.length, 'en')}</span>
              </div>
              <ul className="mt-2 flex gap-2 overflow-x-auto pb-1">
                {p!.images.map((img, i) => (
                  <li key={img.url}>
                    <button
                      className={`h-16 w-20 overflow-hidden rounded-lg border-2 ${i === imgIdx ? 'border-sanad-600' : 'border-ink-100'}`}
                      onClick={() => setImgIdx(i)} aria-label={img.alt}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt={img.alt} loading="lazy" className="h-full w-full object-cover" width="80" height="64" />
                    </button>
                  </li>
                ))}
                {/* Video thumbnail — lazy: payload loads only on open (§5) */}
                {p!.videos.map((v) => (
                  <li key={v.id}>
                    <button
                      className="relative h-16 w-20 overflow-hidden rounded-lg border-2 border-ink-100"
                      onClick={() => setVideoOpen(true)} aria-label={v.title ?? 'video'}
                    >
                      {v.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={v.posterUrl} alt={v.title ?? ''} loading="lazy" className="h-full w-full object-cover" width="80" height="64" />
                      ) : null}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white">▶</span>
                    </button>
                  </li>
                ))}
              </ul>
              {videoOpen && (
                <dialog open className="fixed inset-0 z-50 m-auto max-h-[80vh] w-[min(92vw,760px)] rounded-2xl bg-black/95 p-2" onClick={() => setVideoOpen(false)}>
                  {/* No autoplay, no muted-autosound — user initiated playback only (§5) */}
                  <video controls preload="none" poster={p!.videos[0]?.posterUrl ?? undefined} className="max-h-[76vh] w-full">
                    <source src={p!.videos[0]?.url} type="video/mp4" />
                  </video>
                  <p className="p-2 text-center text-xs text-white/80">{rtl ? p!.videos[0]?.caption : p!.videos[0]?.caption}</p>
                </dialog>
              )}
            </section>

            {/* Summary + CTAs (§6) */}
            <section>
              <div className="flex items-start justify-between gap-3">
                <h1 className="text-2xl font-black leading-snug text-ink-900">{rtl ? p!.nameAr : p!.nameEn}</h1>
                <button onClick={toggleWish} className="btn-ghost btn-sm" aria-label={rtl ? 'المفضلة' : 'Wishlist'}>{wish ? '♥' : '♡'}</button>
              </div>
              <p className="tiny-note mt-1">SKU: {p!.sku} · {rtl ? p!.shortDescAr : p!.shortDescEn}</p>

              <div className="mt-4 rounded-2xl border border-ink-100 bg-white p-4">
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="num text-3xl font-black" style={{ color: 'var(--store-primary, #0f766e)' }}>{f(p!.price.effectivePrice)} {symbol}</span>
                  {p!.price.savings > 0 && (
                    <>
                      <span className="num text-sm text-ink-400 line-through">{f(p!.price.basePrice)} {symbol}</span>
                      <Badge tone="red">{rtl ? `وفّر ${f(p!.price.savings)} ر.س` : `Save ${f(p!.price.savings)} SAR`}</Badge>
                    </>
                  )}
                </div>
                {p!.price.appliedOffer && (
                  <div className="mt-2 rounded-lg bg-red-50 px-3 py-2">
                    <p className="text-xs font-black text-red-700">{rtl ? p!.price.appliedOffer.nameAr : p!.price.appliedOffer.nameEn}</p>
                    <Countdown endsAt={p!.price.offerEndsAt!} serverTime={p!.price.serverTime} rtl={rtl} className="mt-0.5" />
                    {p!.price.appliedOffer.termsAr && <p className="mt-1 text-[10px] text-red-600/80">{rtl ? p!.price.appliedOffer.termsAr : p!.price.appliedOffer.termsEn}</p>}
                  </div>
                )}
                <p className="tiny-note mt-2">
                  {rtl ? `السعر قبل الضريبة — تُضاف ضريبة القيمة المضافة ${Math.round(p!.price.vatRate * 100)}٪ عند الإتمام` : `Excl. VAT — ${Math.round(p!.price.vatRate * 100)}% added at checkout`}
                  {' · '}{rtl ? 'التسوية بالريال (SAR)' : 'Settlement in SAR'}
                </p>
                <p className="tiny-note mt-1">
                  {p!.availability === 'IN_STOCK' ? (rtl ? `متوفر (${num(p!.stock, 'en')})` : `In stock (${p!.stock})`) :
                    p!.availability === 'PRE_ORDER' ? (rtl ? 'طلب مسبق' : 'Pre-order') :
                    p!.availability === 'DISCONTINUED' ? (rtl ? 'متوقف عن البيع' : 'Discontinued') : (rtl ? 'غير متوفر حاليًا' : 'Out of stock')}
                </p>
                {p!.licenseType === 'SUBSCRIPTION' && (
                  <p className="tiny-note mt-1">{rtl ? `ترخيص اشتراك ${p!.subscriptionPeriod === 'ANNUAL' ? 'سنوي' : 'شهري'}` : `${p!.subscriptionPeriod === 'ANNUAL' ? 'Annual' : 'Monthly'} subscription license`}</p>
                )}

                {/* Quantity + training selection */}
                {p!.trainingOptions.length > 0 && (
                  <label className="mt-3 block">
                    <span className="label">{rtl ? 'خيار التدريب' : 'Training option'}</span>
                    <select className="select" value={trainingId} onChange={(e) => setTrainingId(e.target.value)}>
                      <option value="">{rtl ? 'بدون تدريب' : 'No training'}</option>
                      {p!.trainingOptions.map((t) => (
                        <option key={t.id} value={t.id}>{rtl ? t.nameAr : t.nameEn}{t.price > 0 ? ` (+${f(t.price)} ${symbol})` : ` (${rtl ? 'مجاني' : 'free'})`}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="mt-3 block w-32">
                  <span className="label">{rtl ? 'الكمية' : 'Qty'}</span>
                  <input type="number" className="input" min={1} max={99} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} aria-label={rtl ? 'الكمية' : 'Quantity'} />
                </label>

                {/* CTAs — Buy hidden while PAYMENTS=OFF (§6/§20/§22) */}
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {!(data.paymentsMode === 'OFF') && !p!.quoteOnly ? (
                    <button className="btn-primary col-span-1" onClick={addToCart}>{d(rtl, 'أضف إلى السلة', 'Add to cart')}</button>
                  ) : null}
                  {data.rfqEnabled !== false && (
                    <button className={`btn-primary ${!p!.quoteOnly && data.paymentsMode !== 'OFF' ? '' : 'col-span-2'}`} onClick={() => setQuoteOpen(true)} style={{ background: p!.quoteOnly ? 'var(--store-button, #0f766e)' : undefined }}>
                      {rtl ? 'اطلب عرض سعر' : 'Request quote'}
                    </button>
                  )}
                  {p!.availability === 'IN_STOCK' && !p!.quoteOnly && (
                    <button className="btn-outline col-span-2" onClick={addToCart}>{rtl ? 'أضف إلى السلة' : 'Add to cart'}</button>
                  )}
                  <a className="btn-ghost btn-sm col-span-1 text-center" href={`https://wa.me/${(p as unknown as { whatsapp?: string }).whatsapp ?? '966500000000'}`} target="_blank" rel="noopener noreferrer">{rtl ? 'استفسار واتساب' : 'WhatsApp'}</a>
                  <a className="btn-ghost btn-sm col-span-1 text-center" href={`tel:+966500000000`}>{rtl ? 'اتصال' : 'Call'}</a>
                  <Link className="btn-ghost btn-sm col-span-2 text-center" href={`/?openTicket=1#contact`}>{rtl ? 'فتح تذكرة دعم' : 'Create ticket'}</Link>
                </div>
                {data.paymentsMode === 'OFF' && (
                  <p className="tiny-note mt-2 rounded-lg bg-amber-50 px-2 py-1 font-bold text-amber-700">
                    {rtl ? 'الدفع الإلكتروني غير متاح حاليًا. لا ترسل أي بيانات دفع.' : 'Online payments are currently off. Do not send payment details.'}
                  </p>
                )}
                <p className="tiny-note mt-1">{rtl ? 'بوابات البطاقة/Apple Pay/مدى: NOT CONNECTED — بانتظار تفويض حوكمة مستقل.' : 'Card/Apple Pay/Mada gateways: NOT CONNECTED — pending separate governance authorization.'}</p>
              </div>

              {p!.deliveryEstimateAr && (
                <p className="tiny-note mt-3">{rtl ? `التسليم المتوقع: ${p!.deliveryEstimateAr} (تقدير غير مضمون)` : `Estimated delivery: ${p!.deliveryEstimateEn} (estimate, not guaranteed)`}</p>
              )}
            </section>
          </div>

          {/* Tabs */}
          <section className="card mt-6 p-0">
            <div className="flex gap-1 overflow-x-auto border-b border-ink-100 p-2" role="tablist">
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-bold ${tab === t.id ? 'bg-sanad-600 text-white' : 'text-ink-600 hover:bg-ink-50'}`}>
                  {rtl ? t.ar : t.en}
                </button>
              ))}
            </div>
            <div className="p-4">
              {tab === 'desc' && (
                <div className="prose-sm space-y-3">
                  <div dangerouslySetInnerHTML={{ __html: (rtl ? p!.fullDescAr : p!.fullDescEn) ?? `<p>${rtl ? p!.shortDescAr : p!.shortDescEn}</p>` }} />
                  <h3 className="text-sm font-black">{rtl ? 'المشكلة التي يحلها' : 'Problem solved'}</h3>
                  <p className="text-sm text-ink-700">{rtl ? p!.problemAr : p!.problemEn}</p>
                  <h3 className="text-sm font-black">{rtl ? 'العميل المستهدف' : 'Target customer'}</h3>
                  <p className="text-sm text-ink-700">{rtl ? p!.targetCustomerAr : p!.targetCustomerEn}</p>
                  <h3 className="text-sm font-black">{rtl ? 'المزايا' : 'Features'}</h3>
                  <ul className="list-disc space-y-1 ps-5 text-sm text-ink-700">
                    {(rtl ? p!.featuresAr : p!.featuresEn).map((ft, i) => <li key={i}>{ft}</li>)}
                  </ul>
                  <h3 className="text-sm font-black">{rtl ? 'المتطلبات' : 'Requirements'}</h3>
                  <p className="text-sm text-ink-700">{rtl ? p!.requirementsAr : p!.requirementsEn}</p>
                </div>
              )}
              {tab === 'specs' && (
                <table className="table">
                  <thead><tr><th>{rtl ? 'الخصائص' : 'Specification'}</th><th>{rtl ? 'القيمة' : 'Value'}</th></tr></thead>
                  <tbody>
                    {p!.specs.map((s, i) => (
                      <tr key={i}><td className="font-bold">{rtl ? s.labelAr : s.labelEn}</td><td>{rtl ? s.valueAr : s.valueEn}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {tab === 'terms' && (
                <dl className="grid gap-2 sm:grid-cols-2">
                  {([
                    ['purchaseAr', 'شراء', 'Purchase'], ['renewalAr', 'التجديد', 'Renewal'],
                    ['warrantyAr', 'الضمان', 'Warranty'], ['installationAr', 'التركيب', 'Installation'],
                    ['deliveryAr', 'الشحن', 'Delivery'], ['refundAr', 'الاسترجاع', 'Returns'],
                    ['supportAr', 'الدعم', 'Support'], ['trainingAr', 'التدريب', 'Training'],
                  ] as const).map(([k, ar, en]) => {
                    const v = p!.terms[k];
                    if (!v) return null;
                    return (
                      <div key={k} className="rounded-lg border border-ink-100 p-3">
                        <dt className="text-xs font-black text-ink-900">{rtl ? ar : en}</dt>
                        <dd className="mt-1 text-sm text-ink-700">{rtl ? String(p!.terms[k]) : String(p!.terms[k.replace('Ar', 'En')])}</dd>
                      </div>
                    );
                  })}
                  <p className="tiny-note col-span-full">{rtl ? `نسخة الشروط: ${p!.terms.version} — تُسجَّل النسخة المعتمدة عند تأكيد الطلب` : `Terms version ${p!.terms.version} — accepted version recorded at checkout`}</p>
                </dl>
              )}
              {tab === 'training' && (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {p!.trainingOptions.map((t) => (
                    <li key={t.id} className="rounded-lg border border-ink-100 p-3">
                      <p className="text-sm font-black">{rtl ? t.nameAr : t.nameEn}</p>
                      <p className="tiny-note mt-1">{rtl ? t.descAr : t.descEn}</p>
                      <p className="tiny-note mt-1">{t.durationHours ? `${t.durationHours} ${rtl ? 'ساعة' : 'h'}` : ''}{t.availability ? ` · ${t.availability}` : ''}</p>
                      <p className="num mt-1 text-sm font-black text-sanad-700">{t.price > 0 ? `${f(t.price)} ${symbol}` : (rtl ? 'مجاني' : 'Free')}</p>
                    </li>
                  ))}
                </ul>
              )}
              {tab === 'reviews' && (
                p!.reviews.length === 0 ? (
                  <EmptyState title={rtl ? 'لا توجد تقييمات موثقة بعد — نعرض فقط تقييمات المشترين الموثقين' : 'No verified reviews yet — only verified purchases are shown'} />
                ) : (
                  <ul className="space-y-3">
                    {p!.reviews.map((r, i) => (
                      <li key={i} className="rounded-lg border border-ink-100 p-3">
                        <p className="text-sm font-black">{r.authorName} <span className="text-amber-500">{'★'.repeat(r.rating)}</span> <Badge tone="green">{rtl ? 'شراء موثق' : 'Verified'}</Badge></p>
                        <p className="mt-1 text-sm text-ink-700">{r.body}</p>
                      </li>
                    ))}
                  </ul>
                )
              )}
            </div>
          </section>

          {/* Related / Complementary (§7) */}
          {data.related.length > 0 && (
            <section className="mt-6">
              <h2 className="text-lg font-black text-ink-900">{rtl ? REASON_LABEL[data.related[0].reason]?.ar ?? 'اقتراحات لك' : REASON_LABEL[data.related[0].reason]?.en ?? 'Recommended'}</h2>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.related.map((r) => (
                  <li key={r.card.id} className="card p-3">
                    <Link href={`/store/${r.card.slug}`} className="flex gap-3">
                      {r.card.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.card.image} alt={rtl ? r.card.nameAr : r.card.nameEn} loading="lazy" className="h-16 w-16 rounded-lg object-cover" width="64" height="64" />
                      )}
                      <span>
                        <span className="block text-sm font-black leading-snug">{rtl ? r.card.nameAr : r.card.nameEn}</span>
                        <span className="num block tiny-note mt-0.5">{f(r.card.effectivePrice)} {symbol}</span>
                        <span className="block text-[10px] font-bold text-sanad-600">{rtl ? REASON_LABEL[r.reason]?.ar : REASON_LABEL[r.reason]?.en}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="h-20" />
        </main>
      )}

      {quoteOpen && p && (
        <QuoteRequestModal
          slug={storeSlug}
          source="PRODUCT"
          items={[{ productId: p.id, qty, trainingOptionId: trainingId || null }]}
          title={rtl ? p.nameAr : p.nameEn}
          rtl={rtl}
          onClose={closeQuote}
        />
      )}
    </div>
  );
}

function d(rtl: boolean, ar: string, en: string) { return rtl ? ar : en; }

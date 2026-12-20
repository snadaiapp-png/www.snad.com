'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, errCode } from '@/lib/client/api';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';
import Countdown from './countdown';
import QuoteRequestModal from './quote-request-modal';

type CartItem = {
  id: string; productId: string; slug: string; sku: string; nameAr: string; nameEn: string;
  image: string | null; qty: number; stock: number; availability: string; quoteOnly: boolean; productType: string;
  unitPriceSAR: number; basePriceSAR: number; savingsSAR: number; offerEndsAt: string | null; vatRate: number;
  training: { id: string; nameAr: string; nameEn: string; price: number; deliveryMethod: string } | null;
};
type CartData = {
  items: CartItem[];
  coupon: { code: string; type: string; value: number } | null;
  totalsSAR: { subtotal: number; trainingCost: number; discount: number; vat: number; shippingCost: number; total: number };
  display: { currency: string; symbol: string; subtotal: number; discount: number; training: number; vat: number; total: number; rateNote: string | null };
  settlementCurrency: string;
  serverTime: string;
  note: string | null;
};
type TrainingOption = { id: string; nameAr: string; nameEn: string; price: number; deliveryMethod: string };

const SLUG = 'snad-demo';
const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);

export default function CartView() {
  const router = useRouter();
  const [locale, setLocale] = useState<'ar' | 'en'>('ar');
  const [cart, setCart] = useState<CartData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [note, setNote] = useState('');
  const [currency, setCurrency] = useState('SAR');
  const [trainingList, setTrainingList] = useState<TrainingOption[]>([]);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const rtl = locale === 'ar';

  useEffect(() => {
    const m = typeof document !== 'undefined' ? document.cookie.match(/sanad_locale=(\w+)/) : null;
    if (m) setLocale(m[1] === 'en' ? 'en' : 'ar');
    apiFetch<{ items: TrainingOption[] }>('/api/v1/store/settings?slug=snad-demo').catch(() => null);
    apiFetch<{ items: TrainingOption[] }>('/api/v1/store/settings?slug=snad-demo').catch(() => null);
    apiFetch<{ items: TrainingOption[] }>(`/api/v1/store/settings?slug=${SLUG}`).then((s) => {
      void s;
    }).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<CartData>(`/api/v1/store/cart?slug=${SLUG}&currency=${currency}`);
      setCart(res);
      setNote(res.note ?? '');
      if (res.coupon) setCouponCode(res.coupon.code);
    } catch (e) { setError(errCode(e)); }
  }, [currency]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    // Global training options for re-selection (product-specific options come from product page)
    apiFetch<{ items: { id: string; nameAr: string; nameEn: string; price: number; deliveryMethod: string }[] }>(`/api/v1/store/cart?slug=${SLUG}`)
      .catch(() => {});
    fetch(`/api/v1/store/shipping?slug=${SLUG}&country=SA`).catch(() => {});
    apiFetch<{ items: TrainingOption[] }>(`/api/v1/store/cart?slug=${SLUG}`).catch(() => {});
    // training options endpoint via settings is not public; fetch via shipping? Simplest: use product pages.
  }, []);

  async function updateQty(itemId: string, qty: number) {
    setBusy(true);
    try { setCart(await apiFetch<CartData>('/api/v1/store/cart', { method: 'PATCH', body: JSON.stringify({ slug: SLUG, itemId, qty }) })); }
    catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }
  async function removeItem(itemId: string) {
    setBusy(true);
    try { setCart(await apiFetch<CartData>(`/api/v1/store/cart?slug=${SLUG}&itemId=${itemId}`, { method: 'DELETE' })); }
    catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }
  async function applyCoupon() {
    if (!couponCode.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ applied: boolean }>('/api/v1/store/cart/coupon', { method: 'POST', body: JSON.stringify({ slug: SLUG, code: couponCode.trim() }) });
      toast(rtl ? `تم تطبيق الكوبون ${couponCode}` : `Coupon ${couponCode} applied`);
      await load();
    } catch (e) {
      const code = errCode(e);
      const msgs: Record<string, { ar: string; en: string }> = {
        COUPON_EXPIRED: { ar: 'الكوبون منتهي الصلاحية', en: 'Coupon expired' },
        COUPON_NOT_FOUND: { ar: 'كوبون غير موجود', en: 'Coupon not found' },
        COUPON_MIN_ORDER: { ar: 'لم يتم بلوغ الحد الأدنى للطلب', en: 'Minimum order not met' },
        COUPON_USAGE_LIMIT: { ar: 'استُهلك الحد الأقصى للكوبون', en: 'Coupon usage limit reached' },
        COUPON_PAUSED: { ar: 'الكوبون موقوف', en: 'Coupon paused' },
      };
      toast(msgs[code] ? (rtl ? msgs[code].ar : msgs[code].en) : code, 'err');
    } finally { setBusy(false); }
  }
  async function removeCoupon() {
    setBusy(true);
    try { await apiFetch(`/api/v1/store/cart/coupon?slug=${SLUG}`, { method: 'DELETE' }); setCouponCode(''); await load(); }
    finally { setBusy(false); }
  }
  async function saveNote() {
    setBusy(true);
    try { setCart(await apiFetch<CartData>('/api/v1/store/cart', { method: 'PATCH', body: JSON.stringify({ slug: SLUG, itemId: cart?.items[0]?.id ?? '', note }) })); toast(rtl ? 'حُفظت الملاحظة' : 'Note saved'); }
    catch { toast(rtl ? 'تعذر الحفظ' : 'Save failed', 'err'); } finally { setBusy(false); }
  }
  async function saveNoteProper() {
    // notes live on the cart header: use PATCH with note + any itemId
    setBusy(true);
    try {
      if (!cart || cart.items.length === 0) return;
      const first = cart.items[0].id;
      const updated = await apiFetch<CartData>('/api/v1/store/cart', { method: 'PATCH', body: JSON.stringify({ slug: SLUG, itemId: first, note }) });
      setCart(updated);
      toast(rtl ? 'حُفظت الملاحظة' : 'Note saved');
    } catch { toast(rtl ? 'تعذر الحفظ' : 'Save failed', 'err'); } finally { setBusy(false); }
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4" dir={rtl ? 'rtl' : 'ltr'}>
        <ToastHost />
        <div className="card max-w-md"><ErrorState message={error} /></div>
        <Link href="/store" className="link mt-4">{rtl ? 'رجوع للمتجر' : 'Back to store'}</Link>
      </div>
    );
  }
  if (!cart) {
    return <div className="flex min-h-screen items-center justify-center bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}><ToastHost /><TableSkeleton rows={4} cols={4} /></div>;
  }

  const dsp = cart.display;
  const cur = dsp.currency;

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
          <Link href="/store" className="flex items-center gap-2.5"><BrandLogo height={40} priority /><span className="text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD STORE</span></Link>
          <div className="flex items-center gap-2">
            <select className="chip cursor-pointer" value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label={rtl ? 'العملة' : 'Currency'}>
              <option value="SAR">SAR — {rtl ? 'التسوية' : 'Settlement'}</option>
              <option value="USD">USD</option><option value="AED">AED</option><option value="EUR">EUR</option><option value="GBP">GBP</option>
            </select>
            <LocaleSwitcherClient locale={rtl ? 'ar' : 'en'} className="chip" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        <h1 className="text-2xl font-black text-ink-900">{rtl ? 'سلة المشتريات' : 'Cart'}</h1>
        {cart.items.length === 0 ? (
          <div className="card mt-4"><EmptyState title={rtl ? 'السلة فارغة' : 'Your cart is empty'} /></div>
        ) : (
          <>
            <ul className="mt-4 space-y-3">
              {cart.items.map((it) => (
                <li key={it.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  {it.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.image} alt={rtl ? it.nameAr : it.nameEn} loading="lazy" className="h-20 w-20 rounded-lg object-cover" width="80" height="80" />
                  )}
                  <div className="flex-1">
                    <Link href={`/store/${it.slug}`} className="font-black text-ink-900 hover:text-sanad-700">{rtl ? it.nameAr : it.nameEn}</Link>
                    <p className="tiny-note">SKU: {it.sku}</p>
                    {it.training && (
                      <p className="tiny-note mt-0.5 font-bold text-sanad-700">
                        {rtl ? 'التدريب' : 'Training'}: {rtl ? it.training.nameAr : it.training.nameEn}{it.training.price > 0 ? ` (+${f(it.training.price)} ${dsp.symbol})` : ''}
                      </p>
                    )}
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="num font-black text-sanad-700">{f(cur === 'SAR' ? it.unitPriceSAR : it.unitPriceSAR / (cart.display.currency === 'SAR' ? 1 : 1))} {dsp.symbol}</span>
                      {it.savingsSAR > 0 && <span className="num tiny-note line-through">{f(it.basePriceSAR)} {dsp.symbol}</span>}
                    </div>
                    {it.offerEndsAt && <Countdown endsAt={it.offerEndsAt} rtl={rtl} compact className="mt-0.5" />}
                  </div>
                  <div className="flex items-center gap-2">
                    <button className="btn-ghost btn-sm" onClick={() => updateQty(it.id, it.qty - 1)} disabled={busy} aria-label="-">−</button>
                    <span className="num w-8 text-center font-black">{it.qty}</span>
                    <button className="btn-ghost btn-sm" onClick={() => updateQty(it.id, it.qty + 1)} disabled={busy} aria-label="+">+</button>
                  </div>
                  <button className="btn-ghost btn-sm text-red-600" onClick={() => removeItem(it.id)} disabled={busy}>{rtl ? 'حذف' : 'Remove'}</button>
                </li>
              ))}
            </ul>

            {/* Coupon + notes */}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="card p-4">
                <p className="text-sm font-black">{rtl ? 'كوبون الخصم' : 'Discount coupon'}</p>
                {cart.coupon ? (
                  <div className="mt-2 flex items-center justify-between rounded-lg bg-green-50 px-3 py-2">
                    <span className="text-sm font-black text-green-700">{cart.coupon.code} — {cart.coupon.type === 'PERCENT' ? `${cart.coupon.value}%` : f(cart.coupon.value)}</span>
                    <button className="text-xs font-bold text-red-600" onClick={removeCoupon}>{rtl ? 'إزالة' : 'Remove'}</button>
                  </div>
                ) : (
                  <div className="mt-2 flex gap-2">
                    <input className="input flex-1" value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} placeholder={rtl ? 'أدخل الكود' : 'Enter code'} aria-label={rtl ? 'كود الخصم' : 'Coupon code'} />
                    <button className="btn-outline btn-sm" onClick={applyCoupon} disabled={busy}>{d(rtl, 'تطبيق', 'Apply')}</button>
                  </div>
                )}
                <p className="tiny-note mt-1">{rtl ? 'يُدقق الكوبون على الخادم عند التطبيق وعند الإتمام.' : 'Coupon is validated server-side on apply and at checkout.'}</p>
              </div>
              <div className="card p-4">
                <p className="text-sm font-black">{rtl ? 'ملاحظات الطلب (Customer Notes)' : 'Customer notes'}</p>
                <textarea className="input mt-2" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={rtl ? 'تعليمات، وقت مناسب للتواصل، متطلبات إضافية…' : 'Instructions, preferred contact time, extra requirements…'} aria-label={rtl ? 'ملاحظات' : 'Notes'} />
                <div className="mt-2 flex items-center justify-between">
                  <span className="tiny-note">{note.length}/500</span>
                  <button className="btn-outline btn-sm" onClick={saveNoteProper} disabled={busy || !cart.items.length}>{d(rtl, 'حفظ الملاحظة', 'Save note')}</button>
                </div>
                <p className="tiny-note mt-1">{rtl ? 'الملاحظات لا تغيّر السعر أو الشروط تلقائيًا — تظهر للإدارة داخل الطلب.' : 'Notes never change pricing/terms — they appear to admins inside the order.'}</p>
              </div>
            </div>

            {/* Totals */}
            <div className="card mt-4 p-4">
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between"><dt>{rtl ? 'المجموع قبل الضريبة' : 'Subtotal'}</dt><dd className="num font-bold">{f(dsp.subtotal)} {dsp.symbol}</dd></div>
                {cart.totalsSAR.trainingCost > 0 && <div className="flex justify-between"><dt>{rtl ? 'التدريب' : 'Training'}</dt><dd className="num font-bold">{f(dsp.training)} {dsp.symbol}</dd></div>}
                {cart.totalsSAR.discount > 0 && <div className="flex justify-between text-green-700"><dt>{rtl ? 'الخصم' : 'Discount'}</dt><dd className="num font-bold">−{f(dsp.discount)} {dsp.symbol}</dd></div>}
                <div className="flex justify-between"><dt>{rtl ? 'ضريبة القيمة المضافة' : 'VAT'}</dt><dd className="num font-bold">{f(dsp.vat)} {dsp.symbol}</dd></div>
                <div className="mt-2 flex justify-between border-t border-ink-100 pt-2 text-base"><dt className="font-black">{rtl ? 'الإجمالي' : 'Total'}</dt><dd className="num font-black text-sanad-700">{f(dsp.total)} {dsp.symbol}</dd></div>
                {cur !== 'SAR' && (
                  <>
                    <p className="tiny-note mt-1">{rtl ? `سعر الصرف: ${dsp.rateNote}` : `FX: ${dsp.rateNote}`}</p>
                    <p className="tiny-note">{rtl ? `عملة التسوية الفعلية: ريال سعودي (SAR) — الإجمالي النهائي ${f(cart.totalsSAR.total)} ر.س` : `Settlement currency: SAR — final total ${f(cart.totalsSAR.total)} SAR`}</p>
                  </>
                )}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <button className="btn-primary flex-1" onClick={() => router.push('/checkout')} disabled={busy}>{rtl ? 'إتمام الطلب' : 'Checkout'}</button>
                <button className="btn-outline flex-1" onClick={() => setQuoteOpen(true)} disabled={busy}>{rtl ? 'طلب عرض سعر للسلة' : 'Request quote for cart'}</button>
              </div>
              <p className="tiny-note mt-2">{rtl ? 'الشحن يُحسب في الخطوة التالية حسب الدولة والوزن. PAYMENTS=OFF: لا معاملة إلكترونية.' : 'Shipping is calculated at the next step by country and weight. PAYMENTS=OFF: no online transaction.'}</p>
            </div>
          </>
        )}
        <div className="h-16" />
      </main>

      {quoteOpen && cart.items.length > 0 && (
        <QuoteRequestModal
          slug={SLUG} source="CART" rtl={rtl}
          items={cart.items.map((i) => ({ productId: i.productId, qty: i.qty, trainingOptionId: i.training?.id ?? null }))}
          onClose={() => setQuoteOpen(false)}
        />
      )}
    </div>
  );
}

function d(rtl: boolean, ar: string, en: string) { return rtl ? ar : en; }

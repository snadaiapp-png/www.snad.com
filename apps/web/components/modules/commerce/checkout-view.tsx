'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, errCode } from '@/lib/client/api';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';

type CartData = {
  items: { id: string; productId: string; qty: number; unitPriceSAR: number; training: { id: string; nameAr: string; price: number } | null }[];
  totalsSAR: { subtotal: number; trainingCost: number; discount: number; vat: number; total: number };
  coupon: { code: string } | null;
  note: string | null;
};
type ShippingQuote = {
  shipping: { id: string; methodId: string; nameAr: string; nameEn: string; cost: number; etaMinDays: number; etaMaxDays: number; noteAr: string }[];
  delivery: { id: string; nameAr: string; nameEn: string; type: string; cost: number; etaMinDays: number; etaMaxDays: number; conditionsAr: string | null }[];
  weightKg: number; subtotalSAR: number; estimatesAreGuaranteed: boolean;
};
type PaymentMethod = { id: string; nameAr: string; nameEn: string; status: string; kind: string; blocker?: string | null };

const SLUG = 'snad-demo';
const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);

const STEPS = ['customer', 'address', 'shipping', 'notes', 'payment', 'review'] as const;

export default function CheckoutView() {
  const router = useRouter();
  const [locale, setLocale] = useState<'ar' | 'en'>('ar');
  const [cart, setCart] = useState<CartData | null>(null);
  const [quote, setQuote] = useState<ShippingQuote | null>(null);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', city: '', country: 'SA', address: '' });
  const [shippingMethodId, setShippingMethodId] = useState('');
  const [deliveryOptionId, setDeliveryOptionId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'BANK_TRANSFER' | 'INVOICE'>('COD');
  const [notes, setNotes] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [done, setDone] = useState<{ orderNo: string; totals: { total: number } } | null>(null);
  const rtl = locale === 'ar';

  useEffect(() => {
    const m = typeof document !== 'undefined' ? document.cookie.match(/sanad_locale=(\w+)/) : null;
    if (m) setLocale(m[1] === 'en' ? 'en' : 'ar');
    apiFetch<CartData>(`/api/v1/store/cart?slug=${SLUG}`).then((c) => { setCart(c); setNotes(c.note ?? ''); }).catch((e) => setError(errCode(e)));
    apiFetch<{ paymentMethods: PaymentMethod[] }>(`/api/v1/store/settings?slug=${SLUG}`).then((s) => setMethods(s.paymentMethods)).catch(() => {});
  }, []);

  const loadQuote = useCallback(async () => {
    try {
      const q = await apiFetch<ShippingQuote>(`/api/v1/store/shipping?slug=${SLUG}&country=${form.country}`);
      setQuote(q);
      if (q.shipping.length > 0 && !q.shipping.some((s) => s.methodId === shippingMethodId)) setShippingMethodId(q.shipping[0].methodId);
    } catch { setQuote(null); }
  }, [form.country, shippingMethodId]);

  useEffect(() => { loadQuote(); }, [loadQuote]);

  async function placeOrder() {
    if (!cart) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ orderNo: string; totals: { total: number } }>('/api/v1/store/checkout', {
        method: 'POST',
        body: JSON.stringify({
          slug: SLUG,
          customer: { name: form.name, phone: form.phone, email: form.email, city: form.city, country: form.country, address: form.address },
          shippingMethodId,
          deliveryOptionId: deliveryOptionId || null,
          paymentMethod,
          notes,
          termsAccepted: true,
          displayCurrency: 'SAR',
        }),
      });
      setDone(res);
      router.push(`/checkout/result/${res.orderNo}?phone=${encodeURIComponent(form.phone.slice(-4))}`);
    } catch (e) {
      const code = errCode(e);
      const msgs: Record<string, { ar: string; en: string }> = {
        PAYMENTS_DISABLED: { ar: 'طريقة الدفع غير متاحة — PAYMENTS=OFF', en: 'Payment method unavailable — PAYMENTS=OFF' },
        STOCK_INSUFFICIENT: { ar: 'الكمية غير متوفرة', en: 'Insufficient stock' },
        SHIPPING_METHOD_INVALID: { ar: 'طريقة الشحن غير صالحة', en: 'Invalid shipping method' },
        COUPON_EXPIRED: { ar: 'الكوبون منتهي — أُزيل الخصم', en: 'Coupon expired — discount rejected' },
        COUPON_MIN_ORDER: { ar: 'الكوبون لا ينطبق على هذا الطلب', en: 'Coupon does not apply' },
        TERMS_NOT_ACCEPTED: { ar: 'يجب قبول الشروط', en: 'Terms must be accepted' },
      };
      toast(msgs[code] ? (rtl ? msgs[code].ar : msgs[code].en) : code, 'err');
    } finally { setBusy(false); }
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4" dir={rtl ? 'rtl' : 'ltr'}>
        {/* ORDER 17-R3 a11y: every checkout state carries a real <main> landmark */}
        <main className="contents">
          <ToastHost /><div className="card max-w-md"><ErrorState message={error} /></div>
          <Link href="/cart" className="link mt-4">{rtl ? 'رجوع للسلة' : 'Back to cart'}</Link>
        </main>
      </div>
    );
  }
  if (!cart) {
    return <div className="flex min-h-screen items-center justify-center bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}><main className="contents"><ToastHost /><TableSkeleton rows={4} cols={3} /></main></div>;
  }
  if (cart.items.length === 0 && !done) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4" dir={rtl ? 'rtl' : 'ltr'}>
        {/* ORDER 17-R3 a11y: the empty-cart state carries the landmark too */}
        <main className="contents">
          <ToastHost /><div className="card max-w-md"><EmptyState title={rtl ? 'السلة فارغة' : 'Cart is empty'} /></div>
          <Link href="/store" className="link mt-4">{rtl ? 'تصفح المتجر' : 'Browse store'}</Link>
        </main>
      </div>
    );
  }

  type DeliveryRow = NonNullable<ShippingQuote['delivery']>[number] & { conditionsEn?: string | null };
  const deliveryRows = (quote?.delivery ?? []) as DeliveryRow[];
  const offlineMethods = methods.filter((m) => m.status === 'ENABLED' && m.kind === 'OFFLINE');
  const gatewayMethods = methods.filter((m) => m.kind === 'GATEWAY');
  const canNext = step === 0 ? form.name.trim().length >= 2 && form.phone.trim().length >= 7
    : step === 1 ? form.city.trim().length >= 2
    : step === 2 ? shippingMethodId !== ''
    : true;

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <Link href="/store" className="flex items-center gap-2.5"><BrandLogo height={40} priority /><span className="text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD STORE</span></Link>
          <LocaleSwitcherClient locale={rtl ? 'ar' : 'en'} className="chip" />
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        {/* Steps indicator (§22) */}
        <ol className="flex flex-wrap gap-1.5 text-[11px] font-bold">
          {STEPS.map((s, i) => (
            <li key={s} className={`rounded-full px-2.5 py-1 ${i === step ? 'bg-sanad-600 text-white' : i < step ? 'bg-green-100 text-green-800' : 'bg-ink-100 text-ink-500'}`}>
              {rtl ? ['العميل', 'العنوان', 'الشحن', 'التدريب والملاحظات', 'الدفع', 'المراجعة'][i] : ['Customer', 'Address', 'Shipping', 'Training & notes', 'Payment', 'Review'][i]}
            </li>
          ))}
        </ol>

        <div className="card mt-4 p-5">
          {step === 0 && (
            <section>
              <h2 className="text-lg font-black">{rtl ? 'بيانات العميل' : 'Customer'}</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <input className="input" placeholder={rtl ? 'الاسم الكامل *' : 'Full name *'} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <input className="input" dir="ltr" placeholder={rtl ? 'الجوال *' : 'Phone *'} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                <input className="input sm:col-span-2" dir="ltr" type="email" placeholder={rtl ? 'البريد الإلكتروني (اختياري)' : 'Email (optional)'} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
            </section>
          )}
          {step === 1 && (
            <section>
              <h2 className="text-lg font-black">{rtl ? 'العنوان والدولة' : 'Address & country'}</h2>
              <p className="tiny-note mt-1">{rtl ? 'الدولة تحدد العملة المقترحة والشحن والضريبة — تأكيدك مطلوب ولا نعتمد IP وحده.' : 'Country drives currency/tax/shipping suggestions — your confirmation is required (no IP-only decisions).'}</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <select className="select" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} aria-label={rtl ? 'الدولة' : 'Country'}>
                  <option value="SA">{rtl ? 'السعودية' : 'Saudi Arabia'}</option><option value="AE">UAE</option>
                  <option value="KW">{rtl ? 'الكويت' : 'Kuwait'}</option><option value="QA">{rtl ? 'قطر' : 'Qatar'}</option>
                  <option value="OM">{rtl ? 'عمان' : 'Oman'}</option><option value="BH">{rtl ? 'البحرين' : 'Bahrain'}</option>
                  <option value="GB">UK</option><option value="US">US</option>
                </select>
                <input className="input" placeholder={rtl ? 'المدينة *' : 'City *'} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                <input className="input sm:col-span-2" placeholder={rtl ? 'العنوان التفصيلي (اختياري)' : 'Detailed address (optional)'} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
            </section>
          )}
          {step === 2 && (
            <section>
              <h2 className="text-lg font-black">{rtl ? 'الشحن والتسليم' : 'Shipping & delivery'}</h2>
              {quote && quote.weightKg > 0 && <p className="tiny-note mt-1">{rtl ? `الوزن المحسوب: ${f(quote.weightKg)} كجم` : `Calculated weight: ${f(quote.weightKg)} kg`}</p>}
              <h3 className="mt-3 text-sm font-black">{rtl ? 'طريقة الشحن' : 'Shipping method'}</h3>
              <ul className="mt-2 space-y-2">
                {(quote?.shipping ?? []).map((s) => (
                  <li key={s.methodId}>
                    <label className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${shippingMethodId === s.methodId ? 'border-sanad-600 bg-sanad-50' : 'border-ink-100'}`}>
                      <span className="flex items-center gap-2">
                        <input type="radio" name="ship" checked={shippingMethodId === s.methodId} onChange={() => setShippingMethodId(s.methodId)} />
                        <span><span className="block text-sm font-black">{rtl ? s.nameAr : s.nameEn}</span><span className="block tiny-note">{rtl ? `${s.etaMinDays}-${s.etaMaxDays} أيام (تقدير)` : `${s.etaMinDays}-${s.etaMaxDays} days (estimate)`}</span></span>
                      </span>
                      <span className="num text-sm font-black">{s.cost === 0 ? (rtl ? 'مجاني' : 'Free') : `${f(s.cost)} ر.س`}</span>
                    </label>
                  </li>
                ))}
                {quote && quote.shipping.length === 0 && <p className="tiny-note">{rtl ? 'لا توجد طرق شحن متاحة لهذه الدولة — تواصل معنا لترتيب بديل.' : 'No shipping methods for this country — contact us for alternatives.'}</p>}
              </ul>
              <h3 className="mt-4 text-sm font-black">{rtl ? 'خيار التسليم' : 'Delivery option'}</h3>
              <ul className="mt-2 space-y-2">
                <li>
                  <label className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${deliveryOptionId === '' ? 'border-sanad-600 bg-sanad-50' : 'border-ink-100'}`}>
                    <span className="flex items-center gap-2"><input type="radio" name="dlv" checked={deliveryOptionId === ''} onChange={() => setDeliveryOptionId('')} /><span className="text-sm font-black">{rtl ? 'افتراضي — حسب الشحن' : 'Default — as per shipping'}</span></span>
                    <span className="num text-sm font-black">{rtl ? 'بدون رسوم' : 'No fee'}</span>
                  </label>
                </li>
                {(deliveryRows).map((dOpt) => (
                  <li key={dOpt.id}>
                    <label className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${deliveryOptionId === dOpt.id ? 'border-sanad-600 bg-sanad-50' : 'border-ink-100'}`}>
                      <span className="flex items-center gap-2">
                        <input type="radio" name="dlv" checked={deliveryOptionId === dOpt.id} onChange={() => setDeliveryOptionId(dOpt.id)} />
                        <span><span className="block text-sm font-black">{rtl ? dOpt.nameAr : dOpt.nameEn}</span><span className="block tiny-note">{(rtl ? dOpt.conditionsAr : (dOpt.conditionsEn ?? dOpt.conditionsAr))} · {dOpt.etaMinDays}-{dOpt.etaMaxDays} {rtl ? 'أيام' : 'days'}</span></span>
                      </span>
                      <span className="num text-sm font-black">{dOpt.cost === 0 ? (rtl ? 'مجاني' : 'Free') : `+${f(dOpt.cost)} ر.س`}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="tiny-note mt-2">{rtl ? 'كل المواعيد تقديرات — لا نقدم مواعيد مضمونة.' : 'All timings are estimates — no guaranteed dates.'}</p>
            </section>
          )}
          {step === 3 && (
            <section>
              <h2 className="text-lg font-black">{rtl ? 'التدريب والملاحظات' : 'Training & notes'}</h2>
              <p className="tiny-note mt-1">{rtl ? 'التدريب يُختار من صفحة المنتج أو السلة (لكل عنصر). ملاحظات الطلب:' : 'Training is selected per item on the product page/cart. Order notes:'}</p>
              <textarea className="input mt-2" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={rtl ? 'تعليمات التسليم، وقت مناسب للتواصل، متطلبات إضافية…' : 'Delivery instructions, preferred contact time, extra requirements…'} />
              <p className="tiny-note mt-1">{notes.length}/500</p>
            </section>
          )}
          {step === 4 && (
            <section>
              <h2 className="text-lg font-black">{rtl ? 'طريقة الدفع' : 'Payment'}</h2>
              <p className="mt-1 rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">{rtl ? 'PAYMENTS=OFF — لا تتم أي معاملة إلكترونية. الطرق اليدوية فقط:' : 'PAYMENTS=OFF — no online transaction. Offline methods only:'}</p>
              <ul className="mt-3 space-y-2">
                {offlineMethods.map((m) => (
                  <li key={m.id}>
                    <label className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${paymentMethod === m.id ? 'border-sanad-600 bg-sanad-50' : 'border-ink-100'}`}>
                      <span className="flex items-center gap-2"><input type="radio" name="pay" checked={paymentMethod === m.id} onChange={() => setPaymentMethod(m.id as 'COD' | 'BANK_TRANSFER' | 'INVOICE')} /><span className="text-sm font-black">{rtl ? m.nameAr : m.nameEn}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
              <h3 className="mt-4 text-sm font-black">{rtl ? 'بوابات إلكترونية' : 'Electronic gateways'}</h3>
              <ul className="mt-2 grid gap-2 sm:grid-cols-3">
                {gatewayMethods.map((m) => (
                  <li key={m.id} className="rounded-xl border border-dashed border-ink-200 p-3 text-center opacity-70">
                    <p className="text-sm font-black">{rtl ? m.nameAr : m.nameEn}</p>
                    <p className="mt-1 text-[10px] font-black uppercase tracking-wider text-red-600">NOT CONNECTED</p>
                  </li>
                ))}
              </ul>
              <p className="tiny-note mt-2">{rtl ? 'تفعيل البوابات يتطلب تفويض حوكمة وأمان مستقل + بيانات اعتماد من المتجر.' : 'Gateway activation requires separate governance/security authorization + store credentials.'}</p>
            </section>
          )}
          {step === 5 && (
            <section>
              <h2 className="text-lg font-black">{rtl ? 'المراجعة والتأكيد' : 'Review & confirm'}</h2>
              <dl className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                <div><dt className="tiny-note">{rtl ? 'الاسم' : 'Name'}</dt><dd className="font-bold">{form.name}</dd></div>
                <div><dt className="tiny-note">{rtl ? 'الجوال' : 'Phone'}</dt><dd className="font-bold" dir="ltr">{form.phone}</dd></div>
                <div><dt className="tiny-note">{rtl ? 'المدينة/الدولة' : 'City/Country'}</dt><dd className="font-bold">{form.city} / {form.country}</dd></div>
                <div><dt className="tiny-note">{rtl ? 'الدفع' : 'Payment'}</dt><dd className="font-bold">{paymentMethod} ({rtl ? 'يدوي' : 'offline'})</dd></div>
                <div><dt className="tiny-note">{rtl ? 'الشحن' : 'Shipping'}</dt><dd className="font-bold">{rtl ? quote?.shipping.find((s) => s.methodId === shippingMethodId)?.nameAr : quote?.shipping.find((s) => s.methodId === shippingMethodId)?.nameEn}</dd></div>
                <div><dt className="tiny-note">{rtl ? 'الإجمالي المتوقع' : 'Expected total'}</dt><dd className="num font-black text-sanad-700">{f(cart.totalsSAR.total)} ر.س</dd></div>
              </dl>
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} />
                <span>{rtl ? 'أوافق على شروط المنتجات (الترخيص، الضمان، الاسترجاع، الشحن) — تُسجَّل نسخة الشروط مع الطلب.' : 'I accept the product terms (license, warranty, returns, shipping) — the terms version is recorded with the order.'}</span>
              </label>
            </section>
          )}

          <div className="mt-5 flex justify-between">
            <button className="btn-ghost" disabled={step === 0 || busy} onClick={() => setStep((s) => Math.max(0, s - 1))}>{rtl ? 'السابق' : 'Back'}</button>
            {step < STEPS.length - 1 ? (
              <button className="btn-primary" disabled={!canNext} onClick={() => setStep((s) => s + 1)}>{rtl ? 'التالي' : 'Next'}</button>
            ) : (
              <button className="btn-primary" disabled={busy || !termsAccepted} onClick={placeOrder}>
                {busy ? (rtl ? 'جارٍ الإتمام…' : 'Placing…') : (rtl ? 'تأكيد الطلب' : 'Confirm order')}
              </button>
            )}
          </div>
        </div>
        <div className="h-16" />
      </main>
    </div>
  );
}

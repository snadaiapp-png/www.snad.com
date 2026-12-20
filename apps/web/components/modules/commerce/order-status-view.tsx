'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, errCode } from '@/lib/client/api';
import { ErrorState, TableSkeleton, Badge } from '@/components/ui/primitives';
import { ToastHost } from '@/components/ui/flash';
import BrandLogo from '@/components/ui/brand-logo';

type OrderView = {
  orderNo: string; status: string; paymentMethod: string; paymentStatus: string; paymentsMode: string;
  currency: string; subtotal: number; discount: number; shippingCost: number; trainingCost: number; tax: number; total: number;
  shippingName: string | null; deliveryName: string | null; deliveryType: string | null;
  estimate: { earliest: string; latest: string; guaranteed: boolean } | null;
  customerNotes: string | null; termsVersion: number | null;
  timer: {
    executionStartedAt: string | null; promisedDurationHours: number | null;
    targetDeliveryAt: string | null; serverTime: string; displayStatus: string; workflowStatus: string;
  };
  items: { nameAr: string | null; nameEn: string | null; sku: string | null; qty: number; unitPrice: number; trainingName: string | null; trainingPrice: number; image: string | null }[];
};

const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);

/** Order confirmation + server-authoritative delivery timer (§16). */
export default function OrderStatusView({ orderNo }: { orderNo: string }) {
  const [locale, setLocale] = useState<'ar' | 'en'>('ar');
  const [order, setOrder] = useState<OrderView | null>(null);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState<number>(Date.now());
  const rtl = locale === 'ar';

  useEffect(() => {
    const m = typeof document !== 'undefined' ? document.cookie.match(/sanad_locale=(\w+)/) : null;
    if (m) setLocale(m[1] === 'en' ? 'en' : 'ar');
    const url = new URL(typeof window !== 'undefined' ? window.location.href : 'http://x/');
    const fromQuery = url.searchParams.get('phone') ?? '';
    if (fromQuery) { setPhone(fromQuery); verify(fromQuery); }
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verify = useCallback(async (tail?: string) => {
    const value = tail ?? phone;
    if (!value) return;
    setBusy(true); setError(null);
    try {
      setOrder(await apiFetch<OrderView>(`/api/v1/store/orders/${orderNo}?slug=snad-demo&phone=${encodeURIComponent(value)}`));
    } catch (e) {
      const code = errCode(e);
      setError(code === 'VERIFICATION_REQUIRED' ? (rtl ? 'التحقق فشل — أدخل آخر 4 أرقام من جوال الطلب' : 'Verification failed — enter the last 4 digits of the order phone') : code);
    } finally { setBusy(false); }
  }, [phone, orderNo, rtl]);

  const timer = order?.timer;
  const remaining = timer?.targetDeliveryAt ? Math.max(0, Date.parse(timer.targetDeliveryAt) - tick) : null;
  const elapsed = remaining != null && remaining <= 0;

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="border-b border-ink-100 bg-white">
        <div className="mx-auto flex h-16 max-w-3xl items-center px-4">
          <Link href="/store" className="flex items-center gap-2.5"><BrandLogo height={40} priority /><span className="text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD STORE</span></Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        {!order ? (
          <div className="card p-5">
            <h1 className="text-lg font-black">{rtl ? 'متابعة الطلب' : 'Order status'}</h1>
            <p className="tiny-note mt-1">{rtl ? `الطلب: ${orderNo} — للتحقق أدخل آخر 4 أرقام من رقم الجوال المسجّل` : `Order ${orderNo} — enter the last 4 digits of the order phone to verify`}</p>
            <div className="mt-3 flex gap-2">
              <input className="input" dir="ltr" maxLength={4} inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="1234" aria-label={rtl ? 'آخر 4 أرقام' : 'Last 4 digits'} />
              <button className="btn-primary btn-sm" onClick={() => verify()} disabled={busy || phone.length < 4}>{rtl ? 'تحقق' : 'Verify'}</button>
            </div>
            {error && <div className="mt-3"><ErrorState message={error} /></div>}
          </div>
        ) : (
          <>
            <div className="card p-5">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-black">{rtl ? 'تم تأكيد الطلب' : 'Order confirmed'}</h1>
                <Badge tone="blue">{order.status}</Badge>
              </div>
              <p className="num tiny-note mt-1" dir="ltr">{order.orderNo}</p>
              <p className="tiny-note mt-2">
                {rtl ? 'الطلب مسجّل ومحسوب على الخادم. لا معاملة إلكترونية (PAYMENTS=OFF) — ' : 'Recorded and server-computed. No online transaction (PAYMENTS=OFF) — '}
                {rtl ? `طريقة الدفع: ${order.paymentMethod === 'COD' ? 'عند الاستلام' : order.paymentMethod === 'BANK_TRANSFER' ? 'تحويل بنكي' : 'فاتورة آجلة'}` : `payment: ${order.paymentMethod}`}
                {order.paymentStatus === 'AWAITING_OFFLINE' ? (rtl ? ' — بانتظار التسوية' : ' — awaiting offline settlement') : ''}
              </p>
              <p className="tiny-note mt-1">{rtl ? 'ستتواصل معك إدارة المتجر لتأكيد التسوية والتنفيذ.' : 'Store management will contact you to confirm settlement and execution.'}</p>
            </div>

            {/* Delivery timer (server truth) */}
            <div className="card mt-4 p-5">
              <h2 className="text-sm font-black">{rtl ? 'مؤشر التنفيذ والتسليم' : 'Execution & delivery timer'}</h2>
              {timer?.displayStatus === 'NOT_STARTED' && (
                <p className="tiny-note mt-2">{rtl ? 'لم يبدأ التنفيذ بعد — يبدأ العدّاد عندما تؤكد الإدارة بدء التنفيذ.' : 'Execution not started yet — the timer starts when the admin starts execution.'}</p>
              )}
              {timer?.displayStatus === 'IN_EXECUTION' && remaining != null && !elapsed && (
                <div className="mt-2 rounded-xl bg-sanad-50 p-3">
                  <p className="tiny-note">{rtl ? `بدأ التنفيذ: ${new Date(timer.executionStartedAt!).toLocaleString('ar-SA-u-nu-latn')} · المدة المتوقعة: ${timer.promisedDurationHours} ساعة` : `Started: ${timer.executionStartedAt} · Promised: ${timer.promisedDurationHours}h`}</p>
                  <p className="num mt-1 text-2xl font-black text-sanad-700" aria-live="off">
                    {Math.floor(remaining / 3600000)}:{String(Math.floor((remaining % 3600000) / 60000)).padStart(2, '0')}:{String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0')}
                  </p>
                  <p className="tiny-note mt-1">{rtl ? `الهدف: ${new Date(timer.targetDeliveryAt!).toLocaleString('ar-SA-u-nu-latn')} (توقيت الخادم)` : `Target: ${timer.targetDeliveryAt} (server time)`}</p>
                </div>
              )}
              {timer?.displayStatus === 'WINDOW_ELAPSED' && (
                <div className="mt-2 rounded-xl bg-amber-50 p-3">
                  <p className="text-sm font-black text-amber-800">{rtl ? 'انتهت نافذة التسليم المتوقعة' : 'Estimated delivery window elapsed'}</p>
                  <p className="tiny-note mt-1">{rtl ? 'حالة الطلب تتبع سير العمل الفعلي — لا نعرض "تم التسليم" تلقائيًا حتى تأكيد الإدارة.' : 'Order state follows the real workflow — we never auto-mark "delivered" without admin confirmation.'}</p>
                </div>
              )}
              {timer?.displayStatus === 'DELIVERED' && (
                <p className="mt-2 rounded-xl bg-green-50 p-3 text-sm font-black text-green-800">{rtl ? 'تم التسليم (مؤكد من الإدارة)' : 'Delivered (admin-confirmed)'}</p>
              )}
              {order.estimate && (
                <p className="tiny-note mt-2">{rtl ? `نافذة التسليم التقديرية: ${new Date(order.estimate.earliest).toLocaleDateString('ar-SA-u-nu-latn')} — ${new Date(order.estimate.latest).toLocaleDateString('ar-SA-u-nu-latn')} (تقدير غير مضمون)` : `Estimated window: ${order.estimate.earliest.slice(0, 10)} → ${order.estimate.latest.slice(0, 10)} (not guaranteed)`}</p>
              )}
            </div>

            {/* Items + totals */}
            <div className="card mt-4 p-5">
              <h2 className="text-sm font-black">{rtl ? 'البنود' : 'Items'}</h2>
              <ul className="mt-2 divide-y divide-ink-100">
                {order.items.map((it, i) => (
                  <li key={i} className="flex items-center justify-between py-2">
                    <span>
                      <span className="block text-sm font-bold">{rtl ? it.nameAr : it.nameEn}</span>
                      <span className="num tiny-note">{it.sku} × {it.qty}{it.trainingName ? ` · ${rtl ? 'تدريب' : 'training'}: ${it.trainingName}` : ''}</span>
                    </span>
                    <span className="num text-sm font-black">{f(it.unitPrice * it.qty + it.trainingPrice * it.qty)} ر.س</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-sm">
                <div className="flex justify-between"><dt>{rtl ? 'المجموع' : 'Subtotal'}</dt><dd className="num">{f(order.subtotal)} ر.س</dd></div>
                {order.discount > 0 && <div className="flex justify-between text-green-700"><dt>{rtl ? 'الخصم' : 'Discount'}</dt><dd className="num">−{f(order.discount)} ر.س</dd></div>}
                {order.shippingCost > 0 && <div className="flex justify-between"><dt>{rtl ? 'الشحن' : 'Shipping'}</dt><dd className="num">{f(order.shippingCost)} ر.س</dd></div>}
                {order.trainingCost > 0 && <div className="flex justify-between"><dt>{rtl ? 'التدريب' : 'Training'}</dt><dd className="num">{f(order.trainingCost)} ر.س</dd></div>}
                <div className="flex justify-between"><dt>{rtl ? 'ضريبة القيمة المضافة' : 'VAT'}</dt><dd className="num">{f(order.tax)} ر.س</dd></div>
                <div className="flex justify-between border-t border-ink-100 pt-1 text-base font-black"><dt>{rtl ? 'الإجمالي' : 'Total'}</dt><dd className="num text-sanad-700">{f(order.total)} ر.س</dd></div>
              </dl>
              {order.customerNotes && <p className="tiny-note mt-2">{rtl ? 'ملاحظاتك: ' : 'Your notes: '}{order.customerNotes}</p>}
              {order.termsVersion && <p className="tiny-note mt-1">{rtl ? `نسخة الشروط المعتمدة: ${order.termsVersion}` : `Accepted terms version: ${order.termsVersion}`}</p>}
            </div>
            <div className="mt-4 flex gap-2">
              <Link href="/store" className="btn-outline flex-1 text-center">{rtl ? 'متابعة التسوق' : 'Continue shopping'}</Link>
            </div>
          </>
        )}
        <div className="h-16" />
      </main>
    </div>
  );
}

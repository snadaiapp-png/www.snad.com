'use client';

import { useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { TableSkeleton } from '@/components/ui/primitives';
import { ToastHost } from '@/components/ui/flash';

type Analytics = {
  days: number; counts: Record<string, number>;
  funnel: { productViewed: number; addToCart: number; checkoutStarted: number; ordersCreated: number; cartRate: number; orderRate: number };
  revenue: number; ordersCount: number;
  topViewed: { product: { nameAr: string; nameEn: string; sku: string; slug: string } | null; views: number }[];
  topSelling: { product: { nameAr: string; nameEn: string; sku: string; slug: string } | null; qty: number }[];
  revenueByDay: { date: string; total: number; orders: number }[];
  abandoned: { total: number; staleActive: number; explicit: number };
  searchTerms: { term: string; count: number }[];
  zeroResultSearches: { term: string; count: number }[];
  quotes: { requests: number; openDocuments: number };
  offers: { nameAr: string; nameEn: string; type: string; value: number; endsAt: string | null; usedCount: number; views: number }[];
};
const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);

export default function AnalyticsClient({ rtl }: { rtl: boolean }) {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { apiFetch<Analytics>('/api/v1/admin/store/analytics?days=30').then(setData).catch((e) => setError(errCode(e))); }, []);

  if (error) return <p className="card p-4 text-sm font-bold text-red-600">{error}</p>;
  if (!data) return <div className="card"><TableSkeleton rows={4} cols={4} /></div>;

  const maxRev = Math.max(1, ...data.revenueByDay.map((d) => d.total));
  const funnelMax = Math.max(1, data.funnel.productViewed);

  return (
    <div>
      <ToastHost />
      <h1 className="text-xl font-black text-ink-900">{rtl ? 'تحليلات المتجر (30 يومًا)' : 'Store analytics (30d)'}</h1>
      <p className="tiny-note mt-0.5">{rtl ? 'كل الأرقام من أحداث التتبع الفعلية والطلبات الحقيقية — لا أرقام وهمية.' : 'Every number from real journey events and actual orders — no synthetic figures.'}</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-4"><p className="tiny-note">{rtl ? 'الإيراد (30 يومًا)' : 'Revenue (30d)'}</p><p className="num mt-1 text-2xl font-black">{f(data.revenue)} ر.س</p><p className="tiny-note">{f(data.ordersCount)} {rtl ? 'طلب' : 'orders'}</p></div>
        <div className="card p-4"><p className="tiny-note">{rtl ? 'مشاهدات منتجات' : 'Product views'}</p><p className="num mt-1 text-2xl font-black">{f(data.funnel.productViewed)}</p></div>
        <div className="card p-4"><p className="tiny-note">{rtl ? 'طلبات عروض سعر' : 'Quote requests'}</p><p className="num mt-1 text-2xl font-black">{f(data.quotes.requests)}</p><p className="tiny-note">{f(data.quotes.openDocuments)} {rtl ? 'مستند نشط' : 'open docs'}</p></div>
        <div className="card p-4"><p className="tiny-note">{rtl ? 'سلات متروكة' : 'Abandoned carts'}</p><p className="num mt-1 text-2xl font-black">{f(data.abandoned.total)}</p><p className="tiny-note">{f(data.abandoned.staleActive)} {rtl ? 'خاملة 24س+' : 'stale 24h+'}</p></div>
      </div>

      <div className="card mt-4 p-4">
        <p className="text-sm font-black">{rtl ? 'قمع التحويل' : 'Conversion funnel'}</p>
        <ul className="mt-2 space-y-1.5">
          {([['product_viewed', 'مشاهدة منتج', data.funnel.productViewed], ['add_to_cart', 'إضافة للسلة', data.funnel.addToCart], ['checkout_started', 'بدء إتمام', data.funnel.checkoutStarted], ['order_created', 'إنشاء طلب', data.funnel.ordersCreated]] as const).map(([id, ar, v]) => (
            <li key={id} className="flex items-center gap-2">
              <span className="w-24 text-xs font-bold">{ar}</span>
              <span className="h-3 flex-1 rounded-full bg-ink-100"><span className="block h-3 rounded-full bg-sanad-600" style={{ width: `${(v / funnelMax) * 100}%` }} /></span>
              <span className="num w-16 text-end text-xs font-black">{f(v)}</span>
            </li>
          ))}
        </ul>
        <p className="tiny-note mt-2">{rtl ? `معدل السلة: ${data.funnel.cartRate}٪ · معدل الطلب من السلة: ${data.funnel.orderRate}٪` : `Cart rate: ${data.funnel.cartRate}% · cart→order: ${data.funnel.orderRate}%`}</p>
      </div>

      <div className="card mt-4 p-4">
        <p className="text-sm font-black">{rtl ? 'الإيراد اليومي' : 'Daily revenue'}</p>
        <div className="mt-2 flex h-24 items-end gap-0.5" dir="ltr">
          {data.revenueByDay.map((d) => (
            <span key={d.date} className="flex-1 rounded-t bg-sanad-600/80" style={{ height: `${(d.total / maxRev) * 100}%` }} title={`${d.date}: ${f(d.total)}`} />
          ))}
        </div>
        <p className="tiny-note mt-1" dir="ltr">{data.revenueByDay[0]?.date} → {data.revenueByDay.at(-1)?.date}</p>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <p className="text-sm font-black">{rtl ? 'الأكثر مشاهدة' : 'Top viewed'}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {data.topViewed.map((t, i) => <li key={i} className="flex justify-between"><span>{t.product?.nameAr ?? '—'}</span><span className="num font-black">{f(t.views)}</span></li>)}
          </ul>
        </div>
        <div className="card p-4">
          <p className="text-sm font-black">{rtl ? 'الأكثر مبيعًا (كميات فعلية)' : 'Top selling (real qty)'}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {data.topSelling.map((t, i) => <li key={i} className="flex justify-between"><span>{t.product?.nameAr ?? '—'}</span><span className="num font-black">{f(t.qty)}</span></li>)}
          </ul>
        </div>
        <div className="card p-4">
          <p className="text-sm font-black">{rtl ? 'أكثر مصطلحات البحث' : 'Top search terms'}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {data.searchTerms.map((s, i) => <li key={i} className="flex justify-between"><span dir="auto">{s.term}</span><span className="num font-black">{f(s.count)}</span></li>)}
          </ul>
        </div>
        <div className="card p-4">
          <p className="text-sm font-black">{rtl ? 'بحث بلا نتائج (فرص كتالوج)' : 'Zero-result searches (catalog gaps)'}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {data.zeroResultSearches.length === 0 ? <li className="tiny-note">—</li> : data.zeroResultSearches.map((s, i) => <li key={i} className="flex justify-between"><span dir="auto">{s.term}</span><span className="num font-black">{f(s.count)}</span></li>)}
          </ul>
        </div>
        <div className="card p-4 lg:col-span-2">
          <p className="text-sm font-black">{rtl ? 'أداء العروض' : 'Offer performance'}</p>
          <table className="table mt-2">
            <thead><tr><th>{rtl ? 'العرض' : 'Offer'}</th><th>{rtl ? 'النوع' : 'Type'}</th><th>{rtl ? 'القيمة' : 'Value'}</th><th>{rtl ? 'مشاهدات' : 'Views'}</th><th>{rtl ? 'استخدام' : 'Used'}</th><th>{rtl ? 'ينتهي' : 'Ends'}</th></tr></thead>
            <tbody>
              {data.offers.map((o, i) => (
                <tr key={i}><td>{rtl ? o.nameAr : o.nameEn}</td><td>{o.type}</td><td className="num">{f(o.value)}</td><td className="num">{f(o.views)}</td><td className="num">{f(o.usedCount)}</td><td className="num text-xs">{o.endsAt ? o.endsAt.slice(0, 10) : '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { num } from '@/lib/format';
import { TableSkeleton } from '@/components/ui/primitives';
import { ToastHost } from '@/components/ui/flash';

type Overview = {
  products: { total: number; active: number; lowStock: number };
  orders: { last30: number; open: number; revenue30: number };
  quotes: { open: number; newRequests: number };
  carts: { active: number; abandoned: number };
  moderation: { pendingReviews: number };
  offers: { active: number };
  paymentsMode: string;
};

const f = (v: number) => new Intl.NumberFormat('en-US').format(v);

export default function StoreOverview({ rtl }: { rtl: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Overview>('/api/v1/admin/store/overview').then(setData).catch((e) => setError(errCode(e)));
  }, []);

  if (error) return <p className="card p-4 text-sm font-bold text-red-600">{error}</p>;
  if (!data) return <div className="card"><TableSkeleton rows={3} cols={4} /></div>;

  const cards = [
    { ar: 'المنتجات النشطة', en: 'Active products', v: data.products.active, note: rtl ? `${data.products.lowStock} مخزون منخفض` : `${data.products.lowStock} low stock` },
    { ar: 'طلبات 30 يومًا', en: 'Orders (30d)', v: data.orders.last30, note: `${rtl ? 'الإيراد' : 'Revenue'}: ${f(data.orders.revenue30)} ر.س` },
    { ar: 'طلبات مفتوحة', en: 'Open orders', v: data.orders.open, note: rtl ? 'بانتظار التنفيذ' : 'awaiting execution' },
    { ar: 'عروض سعر نشطة', en: 'Open quotes', v: data.quotes.open, note: rtl ? `${data.quotes.newRequests} طلب جديد` : `${data.quotes.newRequests} new requests` },
    { ar: 'سلات نشطة', en: 'Active carts', v: data.carts.active, note: rtl ? `${data.carts.abandoned} متروكة` : `${data.carts.abandoned} abandoned` },
    { ar: 'عروض ترويجية', en: 'Active offers', v: data.offers.active, note: rtl ? 'سارية الآن' : 'live now' },
    { ar: 'تقييمات بانتظار المراجعة', en: 'Pending reviews', v: data.moderation.pendingReviews, note: rtl ? 'تحتاج موافقة' : 'need moderation' },
    { ar: 'المدفوعات', en: 'Payments', v: data.paymentsMode === 'OFF' ? 0 : 1, note: data.paymentsMode === 'OFF' ? 'PAYMENTS=OFF' : 'ON', zeroIsBadge: true },
  ];

  return (
    <div>
      <ToastHost />
      <h1 className="text-xl font-black text-ink-900">{rtl ? 'نظرة عامة على المتجر' : 'Store overview'}</h1>
      <p className="tiny-note mt-0.5">{rtl ? 'كل الأرقام من بيانات فعلية — لا أرقام تجميلية.' : 'Every number from real data — no vanity figures.'}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.en} className="card p-4">
            <p className="tiny-note">{rtl ? c.ar : c.en}</p>
            <p className="num mt-1 text-2xl font-black text-ink-900">
              {c.zeroIsBadge ? (c.v === 0 ? 'OFF' : 'ON') : f(c.v)}
            </p>
            <p className="tiny-note mt-1">{c.note}</p>
          </div>
        ))}
      </div>
      <div className="card mt-4 p-4">
        <p className="text-sm font-black">{rtl ? 'وحدات مركز المتجر' : 'Store modules'}</p>
        <p className="tiny-note mt-1">{rtl ? 'استخدم شريط الوحدات أعلاه للتنقل بين: المنتجات، العروض، الطلبات، عروض السعر، الشحن، العملات، المظهر، التحليلات وغيرها — كل شيء يعمل دون تعديل الكود.' : 'Use the module bar above — products, offers, orders, quotes, shipping, currencies, appearance, analytics and more — all operate without touching source code.'}</p>
      </div>
    </div>
  );
}

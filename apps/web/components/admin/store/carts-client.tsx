'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { EmptyState, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Item = { nameAr: string; nameEn: string; slug?: string; qty: number; price: number };
type Cart = { id: string; cartKey: string; status: string; lastActivityAt: string; createdAt: string; note: string | null; couponCode: string | null; displayCurrency?: string; items: Item[]; valueSAR: number };

export default function CartsClient({ rtl, kind }: { rtl: boolean; kind: 'active' | 'abandoned' }) {
  const [carts, setCarts] = useState<Cart[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ carts: Cart[] }>(`/api/v1/admin/store/carts?kind=${kind}`);
      setCarts(res.carts);
    } catch (e) { toast(errCode(e), 'err'); setCarts([]); }
  }, [kind]);
  useEffect(() => { load(); }, [load]);

  async function mark(c: Cart, status: string) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/carts', { method: 'PATCH', body: JSON.stringify({ id: c.id, status }) });
      toast(rtl ? (status === 'ABANDONED' ? 'وسمت متروكة' : 'أعيد تفعيلها') : (status === 'ABANDONED' ? 'Marked abandoned' : 'Recovered'));
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);
  const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);

  return (
    <div>
      <ToastHost />
      <div>
        <h1 className="text-xl font-black text-ink-900">{kind === 'active' ? t('السلات النشطة', 'Active carts') : t('السلات المتروكة', 'Abandoned carts')}</h1>
        <p className="tiny-note mt-0.5">{kind === 'active'
          ? t('سلات العملاء الجارية (مجهولة الهوية — مفتاح جلسة فقط).', 'Ongoing customer carts (anonymous — session key only).')
          : t('نشطة منذ أكثر من 24 ساعة أو مسموطة متروكة. لا تُرسل رسائل تسويقية تلقائية دون موافقة صالحة.', 'Active >24h or explicitly abandoned. No automated marketing without valid consent.')}</p>
      </div>
      {!carts ? <div className="card mt-4"><TableSkeleton rows={4} cols={5} /></div> : carts.length === 0 ? (
        <div className="card mt-4"><EmptyState title={t('لا توجد سلات', 'No carts')} /></div>
      ) : (
        <div className="mt-4 space-y-2">
          {carts.map((c) => (
            <div key={c.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="num font-black">{c.cartKey.slice(0, 8)}… <Badge tone={c.status === 'ABANDONED' ? 'red' : c.status === 'CONVERTED' ? 'green' : 'gray'}>{c.status}</Badge></p>
                  <p className="tiny-note">{t('آخر نشاط', 'Last activity')}: {new Date(c.lastActivityAt).toLocaleString('ar-SA-u-nu-latn')} · {t('القيمة', 'Value')}: <span className="num font-bold">{f(c.valueSAR)} ر.س</span>{c.couponCode ? ` · ${c.couponCode}` : ''}{c.note ? ` · ${t('ملاحظة', 'note')}: ${c.note.slice(0, 40)}` : ''}</p>
                </div>
                <div className="flex gap-1">
                  {kind === 'abandoned' && c.status !== 'CONVERTED' && (
                    <>
                      <button className="btn-ghost btn-sm" disabled={busy} onClick={() => mark(c, 'ACTIVE')}>{t('إعادة تفعيل', 'Recover')}</button>
                    </>
                  )}
                  {kind === 'active' && (
                    <button className="btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => mark(c, 'ABANDONED')}>{t('وسم متروكة', 'Mark abandoned')}</button>
                  )}
                </div>
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {c.items.map((it, i) => (
                  <li key={i} className="rounded-full bg-ink-50 px-2.5 py-1 text-xs font-bold">{it.nameAr} × {it.qty}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

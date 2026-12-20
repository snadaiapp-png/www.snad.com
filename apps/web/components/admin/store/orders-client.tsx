'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { EmptyState, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Timer = { executionStartedAt: string | null; promisedDurationHours: number | null; targetDeliveryAt: string | null; serverTime: string; displayStatus: string; workflowStatus: string };
type Order = {
  id: string; orderNo: string; status: string; channel: string; paymentMethod: string; paymentStatus: string;
  subtotal: number; discount: number; shippingCost: number; trainingCost: number; tax: number; total: number;
  contactName: string | null; contactPhone: string | null; addressCity: string | null; addressCountry: string | null;
  customerNotes: string | null; internalNotes: string | null; shippingName: string | null; deliveryName: string | null;
  deliveryEtaMinDays: number | null; deliveryEtaMaxDays: number | null; termsVersion: number | null; createdAt: string;
  customer: { name: string } | null; _count: { items: number }; timer: Timer;
};
const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);

export default function OrdersClient({ rtl, canUpdate }: { rtl: boolean; canUpdate: boolean }) {
  const [rows, setRows] = useState<Order[] | null>(null);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [hours, setHours] = useState(24);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ pageSize: '30' });
      if (status) params.set('status', status);
      if (q) params.set('q', q);
      const res = await apiFetch<{ items: Order[] }>(`/api/v1/admin/store/orders?${params}`);
      setRows(res.items);
    } catch (e) { toast(errCode(e), 'err'); setRows([]); }
  }, [status, q]);
  useEffect(() => { load(); }, [load]);

  async function patch(id: string, body: Record<string, unknown>) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/orders', { method: 'PATCH', body: JSON.stringify({ id, ...body }) });
      toast(rtl ? 'تم التنفيذ مع تسجيل التدقيق' : 'Done — audited');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);
  const timerBadge = (s: string) => s === 'IN_EXECUTION' ? 'green' : s === 'WINDOW_ELAPSED' ? 'red' : s === 'DELIVERED' ? 'blue' : 'gray';

  return (
    <div>
      <ToastHost />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-ink-900">{t('الطلبات', 'Orders')}</h1>
          <p className="tiny-note mt-0.5">{t('إدارة الحالة + مؤشر التنفيذ (خادم المعيار) — كل تغيير مسجل بالممثل والقيم القديمة/الجديدة.', 'Status + delivery timer (server-authoritative) — every change audited with actor + old/new values.')}</p>
        </div>
        <div className="flex gap-2">
          <input className="input w-44" placeholder={t('بحث برقم الطلب…', 'Search order #…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select w-36" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('كل الحالات', 'All')}</option>
            <option value="NEW">NEW</option><option value="CONFIRMED">CONFIRMED</option>
            <option value="SHIPPED">SHIPPED</option><option value="DELIVERED">DELIVERED</option><option value="CANCELLED">CANCELLED</option>
          </select>
        </div>
      </div>

      {!rows ? <div className="card mt-4"><TableSkeleton rows={6} cols={6} /></div> : rows.length === 0 ? (
        <div className="card mt-4"><EmptyState title={t('لا توجد طلبات', 'No orders')} /></div>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.map((o) => (
            <div key={o.id} className="card p-4">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-start" onClick={() => setOpenId(openId === o.id ? null : o.id)} aria-expanded={openId === o.id}>
                <span>
                  <span className="num block font-black text-ink-900">{o.orderNo}</span>
                  <span className="block tiny-note">{o.contactName ?? o.customer?.name ?? '—'} · {o.addressCity ?? '—'} · {f(o.total)} ر.س · {o.paymentMethod}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone="gray">{o.status}</Badge>
                  <Badge tone={timerBadge(o.timer.displayStatus)}>{o.timer.displayStatus}</Badge>
                  {o.paymentStatus === 'AWAITING_OFFLINE' && <Badge tone="gray">{rtl ? 'بانتظار تسوية يدوية' : 'Awaiting offline'}</Badge>}
                </span>
              </button>
              {openId === o.id && (
                <div className="mt-3 border-t border-ink-100 pt-3 text-sm">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <p><span className="tiny-note">{t('المجموع قبل الضريبة', 'Subtotal')}:</span> <span className="num font-bold">{f(o.subtotal)}</span></p>
                    <p><span className="tiny-note">{t('الخصم', 'Discount')}:</span> <span className="num font-bold text-green-700">{f(o.discount)}</span></p>
                    <p><span className="tiny-note">{t('الشحن', 'Shipping')}:</span> <span className="num font-bold">{f(o.shippingCost)}</span></p>
                    <p><span className="tiny-note">{t('التدريب', 'Training')}:</span> <span className="num font-bold">{f(o.trainingCost)}</span></p>
                    <p><span className="tiny-note">{t('الضريبة', 'VAT')}:</span> <span className="num font-bold">{f(o.tax)}</span></p>
                    <p><span className="tiny-note">{t('الإجمالي', 'Total')}:</span> <span className="num font-black text-sanad-700">{f(o.total)}</span></p>
                    <p><span className="tiny-note">{t('الشحن', 'Shipping')}:</span> {o.shippingName ?? '—'} {o.deliveryEtaMinDays != null ? `(${o.deliveryEtaMinDays}-${o.deliveryEtaMaxDays} ${t('أيام', 'days')})` : ''}</p>
                    <p><span className="tiny-note">{t('نسخة الشروط', 'Terms version')}:</span> {o.termsVersion ?? '—'}</p>
                    <p><span className="tiny-note">{t('البنود', 'Items')}:</span> {o._count.items}</p>
                  </div>
                  {o.customerNotes && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs font-bold text-amber-800">{rtl ? 'ملاحظات العميل' : 'Customer notes'}: {o.customerNotes}</p>}
                  {o.timer.executionStartedAt && (
                    <p className="tiny-note mt-2">{rtl ? 'التنفيذ بدأ' : 'Execution started'}: {new Date(o.timer.executionStartedAt).toLocaleString('ar-SA-u-nu-latn')} · {rtl ? 'المدة المتوقعة' : 'Promised'}: {o.timer.promisedDurationHours}h · {rtl ? 'الهدف' : 'Target'}: {o.timer.targetDeliveryAt ? new Date(o.timer.targetDeliveryAt).toLocaleString('ar-SA-u-nu-latn') : '—'}</p>
                  )}
                  {o.timer.displayStatus === 'WINDOW_ELAPSED' && (
                    <p className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-bold text-red-700">{rtl ? 'انتهت النافذة المتوقعة — الحالة تظل وفق سير العمل الفعلي ولا تتحول تلقائيًا إلى "تم التسليم".' : 'Estimated window elapsed — status stays workflow-driven; never auto-completes.'}</p>
                  )}
                  {canUpdate && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <select className="select w-40" defaultValue={o.status} onChange={(e) => patch(o.id, { action: 'status', status: e.target.value })}>
                        <option value="NEW">NEW</option><option value="CONFIRMED">CONFIRMED</option>
                        <option value="SHIPPED">SHIPPED</option><option value="DELIVERED">DELIVERED</option><option value="CANCELLED">CANCELLED</option>
                      </select>
                      {['NEW', 'CONFIRMED'].includes(o.status) && !o.timer.executionStartedAt && (
                        <>
                          <input type="number" className="input w-28" min={0.5} step="any" value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label={rtl ? 'المدة الموعودة (ساعات)' : 'Promised hours'} />
                          <button className="btn-primary btn-sm" disabled={busy} onClick={() => patch(o.id, { action: 'start_execution', promisedHours: hours })}>{t('بدء التنفيذ + مؤشر', 'Start execution + timer')}</button>
                        </>
                      )}
                      {o.timer.executionStartedAt && o.status !== 'DELIVERED' && (
                        <>
                          <input type="number" className="input w-28" min={0.5} step="any" value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label={rtl ? 'مدة جديدة' : 'New hours'} />
                          <button className="btn-outline btn-sm" disabled={busy} onClick={() => patch(o.id, { action: 'update_estimate', promisedHours: hours, reason: 'admin adjustment' })}>{t('تحديث المدة', 'Update estimate')}</button>
                          <button className="btn-outline btn-sm" disabled={busy} onClick={() => patch(o.id, { action: 'mark_delivered' })}>{t('تأكيد التسليم', 'Mark delivered')}</button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

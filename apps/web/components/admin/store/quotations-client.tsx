'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { EmptyState, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type QuoteItem = { id: string; productId: string; qty: number; unitPrice: number; nameAr: string | null; nameEn: string | null; sku: string | null; discount: number; trainingName: string | null; trainingPrice: number };
type Quote = {
  id: string; quoteNo: string; version: number; status: string; source: string; customerName: string | null;
  company: string | null; email: string | null; phone: string | null; city: string | null; currency: string;
  subtotal: number; discount: number; tax: number; total: number; trainingCost: number; shippingCost: number;
  validUntil: string | null; notes: string | null; internalNotes: string | null; termsAr: string | null;
  requestedAt: string | null; sentAt: string | null; viewedAt: string | null; shareToken: string | null; createdAt: string;
  items: QuoteItem[];
};
type QuoteRequestRow = {
  id: string; requestId: string; name: string; company: string | null; email: string | null; phone: string | null;
  city: string | null; country: string | null; source: string; status: string; quotationId: string | null; createdAt: string;
  payload: { items: { productId: string; qty: number }[]; notes?: string; budget?: number | null };
};
const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);
const STATUS_TONE: Record<string, 'green' | 'gray' | 'red' | 'blue'> = {
  REQUESTED: 'gray', UNDER_REVIEW: 'gray', DRAFT: 'gray', APPROVED: 'blue', SENT: 'blue', VIEWED: 'blue', ACCEPTED: 'green', REJECTED: 'red', EXPIRED: 'red',
};

export default function QuotationsClient({ rtl, canCreate, canApprove }: { rtl: boolean; canCreate: boolean; canApprove: boolean }) {
  const [tab, setTab] = useState<'documents' | 'requests'>('documents');
  const [docs, setDocs] = useState<Quote[] | null>(null);
  const [reqs, setReqs] = useState<QuoteRequestRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Quote | null>(null);
  const [form, setForm] = useState({ validUntil: '', internalNotes: '', termsAr: '', notes: '' });
  const [discounts, setDiscounts] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    try {
      if (tab === 'documents') {
        const res = await apiFetch<{ items: Quote[] }>('/api/v1/admin/store/quotations?pageSize=50');
        setDocs(res.items);
      } else {
        const res = await apiFetch<{ items: QuoteRequestRow[] }>('/api/v1/admin/store/quotations?kind=requests&pageSize=50');
        setReqs(res.items);
      }
    } catch (e) { toast(errCode(e), 'err'); setDocs([]); setReqs([]); }
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  async function convert(req: QuoteRequestRow) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/quotations', { method: 'POST', body: JSON.stringify({ fromRequestId: req.id, status: 'DRAFT' }) });
      toast(rtl ? 'تم إنشاء مستند عرض السعر (QT-xxxx)' : 'Quotation document created');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  async function transition(q: Quote, status: string) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/quotations', { method: 'PATCH', body: JSON.stringify({ id: q.id, action: 'transition', status }) });
      toast(rtl ? `الحالة الآن: ${status}` : `Status → ${status}`);
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    try {
      const items = editing.items.map((it) => ({ productId: it.productId, qty: it.qty, unitDiscount: discounts[it.id] ?? it.discount }));
      const res = await apiFetch<{ newVersion: boolean; quotation: Quote }>('/api/v1/admin/store/quotations', {
        method: 'PATCH',
        body: JSON.stringify({
          id: editing.id, action: 'edit', items,
          header: {
            validUntil: form.validUntil || null, internalNotes: form.internalNotes || null,
            termsAr: form.termsAr || null, notes: form.notes || null,
          },
        }),
      });
      toast(res.newVersion ? (rtl ? `تم إنشاء نسخة جديدة V${res.quotation.version} — النسخة السابقة محفوظة` : `Created version V${res.quotation.version} — previous preserved`) : (rtl ? 'تم التحديث (لم يُرسل بعد)' : 'Updated (not sent yet)'));
      setEditing(null);
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);

  return (
    <div>
      <ToastHost />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-ink-900">{t('عروض السعر', 'Quotations')}</h1>
          <p className="tiny-note mt-0.5">{t('مسار: طلب → مراجعة → مسودة → اعتماد → إرسال → عرض → قبول/رفض/انتهاء. التعديل بعد الإرسال ينشئ نسخة جديدة (V2، V3…).', 'Workflow: REQUESTED → UNDER_REVIEW → DRAFT → APPROVED → SENT → VIEWED → ACCEPTED/REJECTED/EXPIRED. Editing after send creates a new version.')}</p>
        </div>
        <div className="flex gap-1">
          <button className={`chip ${tab === 'documents' ? '!bg-sanad-600 !text-white' : ''}`} onClick={() => setTab('documents')}>{t('مستندات QT', 'Documents')}</button>
          <button className={`chip ${tab === 'requests' ? '!bg-sanad-600 !text-white' : ''}`} onClick={() => setTab('requests')}>{t('طلبات SN-Q', 'Requests')}</button>
        </div>
      </div>

      {tab === 'requests' && (
        !reqs ? <div className="card mt-4"><TableSkeleton rows={4} cols={5} /></div> : reqs.length === 0 ? (
          <div className="card mt-4"><EmptyState title={t('لا توجد طلبات', 'No requests')} /></div>
        ) : (
          <div className="card mt-4 overflow-x-auto p-0">
            <table className="table">
              <thead><tr><th>{t('المرجع', 'Ref')}</th><th>{t('العميل', 'Customer')}</th><th>{t('المصدر', 'Source')}</th><th>{t('الحالة', 'Status')}</th><th>{t('التاريخ', 'Date')}</th><th>{t('إجراءات', 'Actions')}</th></tr></thead>
              <tbody>
                {reqs.map((r) => (
                  <tr key={r.id}>
                    <td className="num font-black">{r.requestId}</td>
                    <td><span className="block font-bold">{r.name}{r.company ? ` — ${r.company}` : ''}</span><span className="block tiny-note" dir="ltr">{r.email ?? r.phone ?? ''}</span></td>
                    <td>{r.source}</td>
                    <td><Badge tone={r.status === 'CONVERTED' ? 'green' : 'gray'}>{r.status}</Badge></td>
                    <td className="num text-xs">{new Date(r.createdAt).toLocaleDateString('ar-SA-u-nu-latn')}</td>
                    <td>
                      {!r.quotationId && canCreate && <button className="btn-primary btn-sm" disabled={busy} onClick={() => convert(r)}>{t('تحويل لعرض سعر', 'Convert to quote')}</button>}
                      {r.quotationId && <Badge tone="green">{t('محوّل', 'Converted')}</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === 'documents' && (
        !docs ? <div className="card mt-4"><TableSkeleton rows={4} cols={6} /></div> : docs.length === 0 ? (
          <div className="card mt-4"><EmptyState title={t('لا توجد عروض', 'No quotations')} /></div>
        ) : (
          <div className="mt-4 space-y-2">
            {docs.map((qt) => (
              <div key={qt.id} className="card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="num font-black text-ink-900">{qt.quoteNo} — V{qt.version}</p>
                    <p className="tiny-note">{qt.customerName ?? '—'}{qt.company ? ` · ${qt.company}` : ''} · {f(qt.total)} ر.س · {qt.items.length} {t('بند', 'items')}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={STATUS_TONE[qt.status] ?? 'gray'}>{qt.status}</Badge>
                    {canApprove && qt.status === 'DRAFT' && <button className="btn-outline btn-sm" disabled={busy} onClick={() => transition(qt, 'APPROVED')}>{t('اعتماد', 'Approve')}</button>}
                    {canApprove && qt.status === 'APPROVED' && <button className="btn-primary btn-sm" disabled={busy} onClick={() => transition(qt, 'SENT')}>{t('إرسال للعميل', 'Send')}</button>}
                    {qt.status === 'SENT' && !qt.viewedAt && <button className="btn-ghost btn-sm" disabled={busy} onClick={() => transition(qt, 'VIEWED')}>{t('تعليم كـمعروض', 'Mark viewed')}</button>}
                    {['SENT', 'VIEWED'].includes(qt.status) && (
                      <>
                        <button className="btn-ghost btn-sm text-green-700" disabled={busy} onClick={() => transition(qt, 'ACCEPTED')}>{t('قبول', 'Accept')}</button>
                        <button className="btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => transition(qt, 'REJECTED')}>{t('رفض', 'Reject')}</button>
                      </>
                    )}
                    {canCreate && <button className="btn-ghost btn-sm" onClick={() => { setEditing(qt); setForm({ validUntil: qt.validUntil ? qt.validUntil.slice(0, 16) : '', internalNotes: qt.internalNotes ?? '', termsAr: qt.termsAr ?? '', notes: qt.notes ?? '' }); setDiscounts({}); }}>{t('تعديل', 'Edit')}</button>}
                    {qt.shareToken && (
                      <a className="btn-ghost btn-sm" href={`/quote/${qt.quoteNo}?token=${qt.shareToken}`} target="_blank" rel="noopener noreferrer">{t('نسخة العميل (طباعة/PDF)', 'Customer view (print/PDF)')}</a>
                    )}
                  </div>
                </div>
                <ul className="mt-2 divide-y divide-ink-100 text-xs">
                  {qt.items.map((it) => (
                    <li key={it.id} className="flex justify-between py-1">
                      <span>{it.nameAr ?? it.sku} × {it.qty}{it.discount > 0 ? ` (−${f(it.discount)})` : ''}{it.trainingName ? ` · ${it.trainingName}` : ''}</span>
                      <span className="num">{f(it.unitPrice * it.qty - it.discount * it.qty + it.trainingPrice * it.qty)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setEditing(null); }}>
          <div className="my-6 w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">{t('تعديل', 'Edit')} {editing.quoteNo} — V{editing.version}</h2>
              <button className="text-sm font-bold text-ink-400" onClick={() => setEditing(null)} aria-label="close">✕</button>
            </div>
            <p className="tiny-note mt-1">{t('كل الحسابات يعاد حسابها على الخادم. التعديل بعد الإرسال ينشئ نسخة جديدة ولا يمس النسخة السابقة.', 'Totals recomputed server-side. Editing a sent quote creates a new version; the old one stays immutable.')}</p>
            <table className="table mt-3">
              <thead><tr><th>{t('المنتج', 'Product')}</th><th>{t('الكمية', 'Qty')}</th><th>{t('سعر الوحدة', 'Unit')}</th><th>{t('الخصم/وحدة', 'Disc/unit')}</th></tr></thead>
              <tbody>
                {editing.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.nameAr ?? it.sku}</td>
                    <td className="num">{it.qty}</td>
                    <td className="num">{f(it.unitPrice)}</td>
                    <td>
                      <input type="number" className="input w-24" min={0} step="any" defaultValue={it.discount}
                        onChange={(e) => setDiscounts({ ...discounts, [it.id]: Number(e.target.value) })} aria-label={t('الخصم', 'Discount')} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label><span className="label">{t('صالح حتى', 'Valid until')}</span>
                <input type="datetime-local" className="input" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
              </label>
              <label><span className="label">{t('ملاحظات العميل', 'Customer notes')}</span>
                <input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </label>
              <label className="sm:col-span-2"><span className="label">{t('ملاحظات داخلية (للإدارة فقط)', 'Internal notes (admin only)')}</span>
                <textarea className="input" rows={2} value={form.internalNotes} onChange={(e) => setForm({ ...form, internalNotes: e.target.value })} />
              </label>
              <label className="sm:col-span-2"><span className="label">{t('الشروط والأحكام', 'Terms')}</span>
                <textarea className="input" rows={3} value={form.termsAr} onChange={(e) => setForm({ ...form, termsAr: e.target.value })} />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setEditing(null)}>{t('إلغاء', 'Cancel')}</button>
              <button className="btn-primary" onClick={saveEdit} disabled={busy}>{busy ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ', 'Save')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

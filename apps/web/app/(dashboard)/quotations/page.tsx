'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, dateStr, dateTimeStr } from '@/lib/format';
import { Dialog, EmptyState, ErrorState, Field, Pagination, StatusBadge, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Quote = {
  id: string; quoteNo: string; status: string; subtotal: number; tax: number; total: number;
  validUntil: string | null; createdAt: string;
  customer: { id: string; name: string } | null;
  opportunity: { id: string; title: string } | null;
  _count: { items: number };
};
type ListResp = { items: Quote[]; page: number; pageSize: number; total: number };
type CustomerOpt = { id: string; name: string };
type ProductOpt = { id: string; sku: string; nameAr: string; nameEn: string; price: number };

export default function QuotationsPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'quotations.manage');

  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<(Quote & { items?: { id: string; qty: number; unitPrice: number; product: { sku: string; nameAr: string; nameEn: string } }[] }) | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [cCustomer, setCCustomer] = useState('');
  const [cItems, setCItems] = useState<{ productId: string; qty: number }[]>([{ productId: '', qty: 1 }]);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      const seqData = await apiFetch<ListResp>(`/api/v1/quotations?${params}`);
      if (loadSeq.current === seq) setData(seqData);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q, status]);

  useEffect(() => { load(); }, [load]);

  async function openDetail(o: Quote) {
    const full = await apiFetch<typeof detail>(`/api/v1/quotations/${o.id}`);
    setDetail(full);
  }

  async function action(o: Quote, act: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/quotations/${o.id}`, { method: 'PATCH', body: JSON.stringify({ action: act }) });
      toast(act === 'convert' ? d.quotations.converted : d.common.saved);
      if (detail?.id === o.id) await openDetail(o);
      await load();
    } catch (e) {
      const code = errCode(e);
      toast(code === 'ONLY_SENT_DECIDABLE' || code === 'ONLY_ACCEPTED_CONVERTIBLE' ? d.quotations.onlySentCanBeAccepted : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function openCreate() {
    try {
      const [c, p] = await Promise.all([
        apiFetch<{ items: CustomerOpt[] }>('/api/v1/customers?pageSize=100'),
        apiFetch<{ items: ProductOpt[] }>('/api/v1/products?pageSize=100&status=ACTIVE'),
      ]);
      setCustomers(c.items);
      setProducts(p.items);
      setCCustomer('');
      setCItems([{ productId: '', qty: 1 }]);
      setCreateOpen(true);
    } catch {
      toast(d.errors.network, 'err');
    }
  }

  async function saveCreate() {
    const items = cItems.filter((i) => i.productId && i.qty > 0);
    if (items.length === 0) { toast(d.orders.itemsRequired, 'err'); return; }
    setBusy(true);
    try {
      await apiFetch('/api/v1/quotations', { method: 'POST', body: JSON.stringify({ customerId: cCustomer, items }) });
      toast(d.common.saved);
      setCreateOpen(false);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.quotations.title}</h1>
          <p className="page-sub">{d.quotations.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={openCreate}>+ {d.quotations.addFrom}</button> : null}
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="q">{d.common.search}</label>
          <input id="q" className="input" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <div className="w-44">
          <label className="label" htmlFor="st">{d.common.status}</label>
          <select id="st" className="select" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">{d.common.all}</option>
            {['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED'].map((s) => <option key={s} value={s}>{(d.quotations as unknown as Record<string, string>)[`status${s}`]}</option>)}
          </select>
        </div>
      </div>

      <div className="card">
        {error ? <ErrorState message={error} onRetry={load} retryLabel={d.states.retry} />
         : !data ? <TableSkeleton rows={5} cols={6} />
         : data.items.length === 0 ? <EmptyState title={d.states.empty} hint={d.states.emptyHint} />
         : (
          <>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{d.quotations.quoteNo}</th>
                    <th>{d.common.customer}</th>
                    <th className="text-end">{d.common.total}</th>
                    <th>{d.common.status}</th>
                    <th className="text-end">{d.quotations.validUntil}</th>
                    <th className="text-end">{d.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((qt) => (
                    <tr key={qt.id}>
                      <td className="num font-bold">{qt.quoteNo}</td>
                      <td>{qt.customer?.name ?? '—'}</td>
                      <td className="num text-end font-bold">{money(qt.total, locale, meta.tenant?.currency)}</td>
                      <td><StatusBadge status={qt.status} prefix="quotations.status" d={d} /></td>
                      <td className="text-end text-xs text-ink-700/60">{dateStr(qt.validUntil, locale)}</td>
                      <td className="text-end"><button className="btn-ghost btn-sm" onClick={() => openDetail(qt)}>{d.common.view}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </>
        )}
      </div>

      {/* Detail + actions */}
      <Dialog open={Boolean(detail)} title={`${d.quotations.quoteNo}: ${detail?.quoteNo ?? ''}`} onClose={() => setDetail(null)} wide>
        {detail ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <StatusBadge status={detail.status} prefix="quotations.status" d={d} />
              {detail.opportunity ? <Badge tone="gold">{d.quotations.fromOpportunity}: {detail.opportunity.title}</Badge> : null}
            </div>
            <p className="text-sm"><span className="font-bold">{d.common.customer}: </span>{detail.customer?.name ?? '—'}</p>
            <table className="tbl">
              <thead><tr><th>{d.common.name}</th><th className="text-end">{d.common.qty}</th><th className="text-end">{d.common.price}</th><th className="text-end">{d.common.total}</th></tr></thead>
              <tbody>
                {(detail.items ?? []).map((it) => (
                  <tr key={it.id}>
                    <td>{locale === 'en' ? it.product.nameEn : it.product.nameAr}</td>
                    <td className="num text-end">{it.qty}</td>
                    <td className="num text-end">{money(it.unitPrice, locale, meta.tenant?.currency)}</td>
                    <td className="num text-end font-bold">{money(it.qty * it.unitPrice, locale, meta.tenant?.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="ms-auto max-w-xs space-y-1 text-sm">
              <p className="flex justify-between"><span>{d.common.subtotal}</span><span className="num">{money(detail.subtotal, locale, meta.tenant?.currency)}</span></p>
              <p className="flex justify-between"><span>{d.common.tax}</span><span className="num">{money(detail.tax, locale, meta.tenant?.currency)}</span></p>
              <p className="flex justify-between border-t border-ink-100 pt-1 font-black"><span>{d.common.total}</span><span className="num">{money(detail.total, locale, meta.tenant?.currency)}</span></p>
            </div>
            <p className="tiny-note">{d.invoices.vatNo}</p>
            {canManage ? (
              <div className="flex flex-wrap justify-end gap-2">
                {detail.status === 'DRAFT' ? <button className="btn-primary" disabled={busy} onClick={() => action(detail, 'send')}>{d.quotations.sendAction}</button> : null}
                {detail.status === 'SENT' ? (
                  <>
                    <button className="btn-primary" disabled={busy} onClick={() => action(detail, 'accept')}>{d.quotations.acceptAction}</button>
                    <button className="btn-danger" disabled={busy} onClick={() => action(detail, 'reject')}>{d.quotations.rejectAction}</button>
                  </>
                ) : null}
                {detail.status === 'ACCEPTED' ? <button className="btn-primary" disabled={busy} onClick={() => action(detail, 'convert')}>{d.quotations.toInvoice}</button> : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* Create quotation */}
      <Dialog open={createOpen} title={d.quotations.addFrom} onClose={() => setCreateOpen(false)} wide>
        <div className="space-y-4">
          <Field label={d.common.customer}>
            <select className="select" value={cCustomer} onChange={(e) => setCCustomer(e.target.value)}>
              <option value="">{d.common.none}</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          {cItems.map((item, idx) => (
            <div key={idx} className="flex items-end gap-2">
              <div className="flex-1">
                <label className="label">{idx === 0 ? d.quotations.items : ''}</label>
                <select className="select" value={item.productId} onChange={(e) => {
                  const next = [...cItems]; next[idx] = { ...next[idx], productId: e.target.value }; setCItems(next);
                }}>
                  <option value="">—</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{(locale === 'en' ? p.nameEn : p.nameAr) + ' · ' + p.sku}</option>)}
                </select>
              </div>
              <div className="w-24">
                <label className="label">{d.common.qty}</label>
                <input className="input num" type="number" min="1" value={item.qty} onChange={(e) => {
                  const next = [...cItems]; next[idx] = { ...next[idx], qty: Math.max(1, Number(e.target.value)) }; setCItems(next);
                }} />
              </div>
              {cItems.length > 1 ? <button className="btn-danger btn-sm" onClick={() => setCItems(cItems.filter((_, i) => i !== idx))}>✕</button> : null}
            </div>
          ))}
          <button className="btn-ghost btn-sm" onClick={() => setCItems([...cItems, { productId: '', qty: 1 }])}>+ {d.common.add}</button>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setCreateOpen(false)}>{d.common.cancel}</button>
          <button className="btn-primary" onClick={saveCreate} disabled={busy}>{busy ? d.common.loading : d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

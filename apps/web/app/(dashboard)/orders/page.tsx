'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, dateTimeStr } from '@/lib/format';
import { Dialog, EmptyState, ErrorState, Field, Pagination, StatusBadge, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Order = {
  id: string; orderNo: string; status: string; channel: string; paymentMethod: string;
  subtotal: number; tax: number; total: number; createdAt: string;
  customer: { id: string; name: string } | null; _count: { items: number };
  items?: { id: string; qty: number; unitPrice: number; product: { sku: string; nameAr: string; nameEn: string } }[];
  invoices?: { id: string; invoiceNo: string; status: string; total: number }[];
};
type ListResp = { items: Order[]; page: number; pageSize: number; total: number };
type CustomerOpt = { id: string; name: string };
type ProductOpt = { id: string; sku: string; nameAr: string; nameEn: string; price: number; stock: number };

export default function OrdersPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'orders.manage');

  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);

  // Create modal state (CRM channel)
  const [createOpen, setCreateOpen] = useState(false);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [cCustomer, setCCustomer] = useState('');
  const [cItems, setCItems] = useState<{ productId: string; qty: number }[]>([{ productId: '', qty: 1 }]);
  const [cPayment, setCPayment] = useState<'COD' | 'BANK_TRANSFER'>('COD');

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      const seqData = await apiFetch<ListResp>(`/api/v1/orders?${params}`);
      if (loadSeq.current === seq) setData(seqData);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q, status]);

  useEffect(() => { load(); }, [load]);

  async function openDetail(o: Order) {
    try {
      const full = await apiFetch<Order>(`/api/v1/orders/${o.id}`);
      setDetail(full);
    } catch {
      toast(d.errors.network, 'err');
    }
  }

  async function action(o: Order, act: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/orders/${o.id}`, { method: 'PATCH', body: JSON.stringify({ action: act }) });
      toast(d.common.saved);
      if (detail?.id === o.id) await openDetail(o);
      await load();
    } catch (e) {
      const code = errCode(e);
      toast(code === 'INVALID_TRANSITION' ? d.orders.cannotCancel : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function createInvoice(o: Order) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/orders/${o.id}/invoice`, { method: 'POST' });
      toast(d.orders.invoiced);
      await openDetail(o);
      await load();
    } catch (e) {
      toast(errCode(e) === 'ALREADY_INVOICED' ? d.quotations.converted : d.common.savedFailed, 'err');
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
    if (!cCustomer) { toast(d.orders.customerRequired, 'err'); return; }
    const items = cItems.filter((i) => i.productId && i.qty > 0);
    if (items.length === 0) { toast(d.orders.itemsRequired, 'err'); return; }
    setBusy(true);
    try {
      await apiFetch('/api/v1/orders', { method: 'POST', body: JSON.stringify({ customerId: cCustomer, items, paymentMethod: cPayment }) });
      toast(d.common.saved);
      setCreateOpen(false);
      await load();
    } catch (e) {
      const code = errCode(e);
      toast(code === 'STOCK_INSUFFICIENT' ? d.orders.stockInsufficient : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  const nextActions = (o: Order): { label: string; act: string; tone: string }[] => {
    if (!canManage) return [];
    switch (o.status) {
      case 'NEW': return [{ label: d.orders.confirmAction, act: 'confirm', tone: 'primary' }, { label: d.orders.cancelAction, act: 'cancel', tone: 'danger' }];
      case 'CONFIRMED': return [{ label: d.orders.shipAction, act: 'ship', tone: 'primary' }, { label: d.orders.cancelAction, act: 'cancel', tone: 'danger' }];
      case 'SHIPPED': return [{ label: d.orders.deliverAction, act: 'deliver', tone: 'primary' }];
      default: return [];
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.orders.title}</h1>
          <p className="page-sub">{d.orders.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={openCreate}>+ {d.orders.createTitle}</button> : null}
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
            {['NEW', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'].map((s) => <option key={s} value={s}>{(d.orders as unknown as Record<string, string>)[`status${s}`]}</option>)}
          </select>
        </div>
      </div>

      <div className="card">
        {error ? <ErrorState message={error} onRetry={load} retryLabel={d.states.retry} />
         : !data ? <TableSkeleton rows={6} cols={6} />
         : data.items.length === 0 ? <EmptyState title={d.states.empty} hint={d.states.emptyHint} />
         : (
          <>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{d.orders.orderNo}</th>
                    <th>{d.common.customer}</th>
                    <th>{d.orders.channel}</th>
                    <th className="text-end">{d.common.total}</th>
                    <th>{d.common.status}</th>
                    <th className="text-end">{d.common.date}</th>
                    <th className="text-end">{d.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((o) => (
                    <tr key={o.id}>
                      <td className="num font-bold">{o.orderNo}</td>
                      <td>{o.customer?.name ?? '—'}</td>
                      <td><Badge tone={o.channel === 'STORE' ? 'blue' : 'gold'}>{(d.orders as unknown as Record<string, string>)[`channel${o.channel}`]}</Badge></td>
                      <td className="num text-end font-bold">{money(o.total, locale, meta.tenant?.currency)}</td>
                      <td><StatusBadge status={o.status} prefix="orders.status" d={d} /></td>
                      <td className="text-end text-xs text-ink-700/60">{dateTimeStr(o.createdAt, locale)}</td>
                      <td className="text-end">
                        <button className="btn-ghost btn-sm" onClick={() => openDetail(o)}>{d.common.view}</button>
                      </td>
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

      {/* Detail dialog */}
      <Dialog open={Boolean(detail)} title={`${d.orders.orderNo}: ${detail?.orderNo ?? ''}`} onClose={() => setDetail(null)} wide>
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={detail.status} prefix="orders.status" d={d} />
              <Badge tone={detail.channel === 'STORE' ? 'blue' : 'gold'}>{(d.orders as unknown as Record<string, string>)[`channel${detail.channel}`]}</Badge>
              <span className="tiny-note">{(d.orders as unknown as Record<string, string>)[`method${detail.paymentMethod}`]}</span>
            </div>
            <p className="text-sm"><span className="font-bold">{d.common.customer}: </span>{detail.customer?.name ?? '—'}</p>
            <table className="tbl">
              <thead>
                <tr><th>{d.common.name}</th><th className="text-end">{d.common.qty}</th><th className="text-end">{d.common.price}</th><th className="text-end">{d.common.total}</th></tr>
              </thead>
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
            {detail.invoices && detail.invoices.length > 0 ? (
              <p className="tiny-note">{d.invoices.title}: {detail.invoices.map((i) => `${i.invoiceNo}`).join('، ')}</p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              {canManage && detail.invoices?.length === 0 && ['CONFIRMED', 'SHIPPED', 'DELIVERED'].includes(detail.status) ? (
                <button className="btn-ghost" disabled={busy} onClick={() => createInvoice(detail)}>{d.orders.invoiceAction}</button>
              ) : null}
              {nextActions(detail).map((a) => (
                <button key={a.act} className={a.tone === 'danger' ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={() => action(detail, a.act)}>{a.label}</button>
              ))}
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Create CRM order */}
      <Dialog open={createOpen} title={d.orders.createTitle} onClose={() => setCreateOpen(false)} wide>
        <div className="space-y-4">
          <Field label={d.common.customer}>
            <select className="select" value={cCustomer} onChange={(e) => setCCustomer(e.target.value)}>
              <option value="">{d.orders.selectCustomer}</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          {cItems.map((item, idx) => (
            <div key={idx} className="flex items-end gap-2">
              <div className="flex-1">
                <label className="label">{idx === 0 ? d.orders.items : ''}</label>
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
              {cItems.length > 1 ? (
                <button className="btn-danger btn-sm" onClick={() => setCItems(cItems.filter((_, i) => i !== idx))}>✕</button>
              ) : null}
            </div>
          ))}
          <button className="btn-ghost btn-sm" onClick={() => setCItems([...cItems, { productId: '', qty: 1 }])}>+ {d.common.add}</button>
          <Field label={d.orders.paymentMethod}>
            <select className="select" value={cPayment} onChange={(e) => setCPayment(e.target.value as 'COD' | 'BANK_TRANSFER')}>
              <option value="COD">{d.orders.methodCOD}</option>
              <option value="BANK_TRANSFER">{d.orders.methodBANK_TRANSFER}</option>
            </select>
          </Field>
          <p className="rounded-lg bg-amber-50 p-3 text-xs font-bold text-amber-700">{d.common.paymentsOff}</p>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setCreateOpen(false)}>{d.common.cancel}</button>
          <button className="btn-primary" onClick={saveCreate} disabled={busy}>{busy ? d.common.loading : d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, num, dateStr } from '@/lib/format';
import { Dialog, EmptyState, ErrorState, Field, Pagination, StatusBadge, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Customer = { id: string; name: string; email: string | null; phone: string | null; city: string | null; status: string; createdAt: string; ordersCount: number; totalSpent: number };
type ListResp = { items: Customer[]; page: number; pageSize: number; total: number };

const emptyForm = { name: '', email: '', phone: '', city: '', status: 'ACTIVE', notes: '' };

export default function CustomersPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'customers.manage');

  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<{ open: boolean; id?: string }>({ open: false });
  const [form, setForm] = useState({ ...emptyForm });
  const [busy, setBusy] = useState(false);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (q) params.set('q', q);
      const seqData = await apiFetch<ListResp>(`/api/v1/customers?${params}`);
      if (loadSeq.current === seq) setData(seqData);
    } catch (e) {
      setError(errCode(e) === 'FORBIDDEN:customers.view' ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q]);

  useEffect(() => { load(); }, [load]);

  function openCreate() { setForm({ ...emptyForm }); setModal({ open: true }); }
  function openEdit(c: Customer) {
    setForm({ name: c.name, email: c.email ?? '', phone: c.phone ?? '', city: c.city ?? '', status: c.status, notes: '' });
    setModal({ open: true, id: c.id });
  }

  async function save() {
    if (form.name.trim().length < 2) { toast(d.common.required, 'err'); return; }
    setBusy(true);
    try {
      if (modal.id) {
        await apiFetch(`/api/v1/customers/${modal.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/v1/customers', { method: 'POST', body: JSON.stringify(form) });
      }
      toast(d.common.saved);
      setModal({ open: false });
      await load();
    } catch (e) {
      toast(errCode(e) === 'VALIDATION_ERROR' ? d.common.savedFailed : d.errors.network, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: Customer) {
    if (!window.confirm(d.customers.deleteConfirm)) return;
    try {
      await apiFetch(`/api/v1/customers/${c.id}`, { method: 'DELETE' });
      toast(d.common.deleted);
      await load();
    } catch (e) {
      toast(errCode(e) === 'HAS_RECORDS' ? d.customers.hasRecords : d.common.savedFailed, 'err');
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.customers.title}</h1>
          <p className="page-sub">{d.customers.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={openCreate}>+ {d.customers.addTitle}</button> : null}
      </div>

      <div className="card p-4">
        <label className="label" htmlFor="q">{d.common.search}</label>
        <input id="q" className="input" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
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
                    <th>{d.common.name}</th>
                    <th>{d.common.email}</th>
                    <th>{d.common.phone}</th>
                    <th>{d.common.city}</th>
                    <th className="text-end">{d.customers.ordersCount}</th>
                    <th className="text-end">{d.customers.totalSpent}</th>
                    <th>{d.common.status}</th>
                    {canManage ? <th className="text-end">{d.common.actions}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((c) => (
                    <tr key={c.id}>
                      <td className="font-bold">{c.name}</td>
                      <td dir="ltr" className="text-xs">{c.email ?? '—'}</td>
                      <td dir="ltr" className="num text-xs">{c.phone ?? '—'}</td>
                      <td>{c.city ?? '—'}</td>
                      <td className="num text-end">{num(c.ordersCount, locale)}</td>
                      <td className="num text-end font-bold">{money(c.totalSpent, locale, meta.tenant?.currency)}</td>
                      <td><StatusBadge status={c.status} prefix="customers." d={d} /></td>
                      {canManage ? (
                        <td className="text-end">
                          <div className="flex justify-end gap-1.5">
                            <button className="btn-ghost btn-sm" onClick={() => openEdit(c)}>{d.common.edit}</button>
                            <button className="btn-danger btn-sm" onClick={() => remove(c)}>{d.common.delete}</button>
                          </div>
                        </td>
                      ) : null}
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

      <Dialog open={modal.open} title={modal.id ? d.common.edit : d.customers.addTitle} onClose={() => setModal({ open: false })} wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={d.common.name}>
            <input className="input" value={form.name} onChange={set('name')} />
          </Field>
          <Field label={d.common.email}>
            <input className="input" dir="ltr" type="email" value={form.email} onChange={set('email')} />
          </Field>
          <Field label={d.common.phone}>
            <input className="input" dir="ltr" value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label={d.common.city}>
            <input className="input" value={form.city} onChange={set('city')} />
          </Field>
          <Field label={d.common.status}>
            <select className="select" value={form.status} onChange={set('status')}>
              {['ACTIVE', 'VIP', 'INACTIVE'].map((s) => <option key={s} value={s}>{(d.customers as unknown as Record<string, string>)[s.toLowerCase()] ?? s}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setModal({ open: false })}>{d.common.cancel}</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? d.common.loading : d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

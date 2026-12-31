'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { dateTimeStr } from '@/lib/format';
import { Dialog, EmptyState, ErrorState, Field, Pagination, StatusBadge, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Ticket = {
  id: string; ticketNo: string; subject: string; priority: string; status: string; createdAt: string;
  customer: { id: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  _count: { replies: number };
};
type ListResp = { items: Ticket[]; page: number; pageSize: number; total: number };
type Detail = Ticket & {
  body: string;
  replies: { id: string; body: string; createdAt: string; author: { name: string; role: string } | null }[];
};
type CustomerOpt = { id: string; name: string };
type UserOpt = { id: string; name: string };

export default function TicketsPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'tickets.manage');

  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reply, setReply] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [form, setForm] = useState({ customerId: '', subject: '', body: '', priority: 'MEDIUM' });

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      const seqData = await apiFetch<ListResp>(`/api/v1/tickets?${params}`);
      if (loadSeq.current === seq) setData(seqData);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q, status]);

  useEffect(() => { load(); }, [load]);

  async function openDetail(t: Ticket) {
    try {
      const full = await apiFetch<Detail>(`/api/v1/tickets/${t.id}`);
      setDetail(full);
      setReply('');
    } catch {
      toast(d.errors.network, 'err');
    }
  }

  async function act(t: { id: string }, action: string, extra?: Record<string, unknown>) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/tickets/${t.id}`, { method: 'PATCH', body: JSON.stringify({ action, ...extra }) });
      toast(d.common.saved);
      if (detail?.id === t.id) await openDetail(detail);
      await load();
    } catch (e) {
      toast(errCode(e) === 'ASSIGNEE_NOT_FOUND' ? d.errors['404'] : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function sendReply() {
    if (!reply.trim()) { toast(d.tickets.replyEmpty, 'err'); return; }
    if (!detail) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/tickets/${detail.id}/replies`, { method: 'POST', body: JSON.stringify({ body: reply.trim() }) });
      setReply('');
      toast(d.common.saved);
      await openDetail(detail);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function openCreate() {
    try {
      const c = await apiFetch<{ items: CustomerOpt[] }>('/api/v1/customers?pageSize=100');
      setCustomers(c.items);
      setForm({ customerId: '', subject: '', body: '', priority: 'MEDIUM' });
      setCreateOpen(true);
    } catch {
      toast(d.errors.network, 'err');
    }
  }

  async function saveCreate() {
    if (!form.customerId) { toast(d.tickets.customerRequired, 'err'); return; }
    if (form.subject.trim().length < 3 || form.body.trim().length < 3) { toast(d.common.required, 'err'); return; }
    setBusy(true);
    try {
      await apiFetch('/api/v1/tickets', { method: 'POST', body: JSON.stringify(form) });
      toast(d.common.saved);
      setCreateOpen(false);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  const prioTone = (p: string) => (p === 'URGENT' ? 'red' : p === 'HIGH' ? 'amber' : p === 'MEDIUM' ? 'blue' : 'gray') as 'red' | 'amber' | 'blue' | 'gray';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.tickets.title}</h1>
          <p className="page-sub">{d.tickets.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={openCreate}>+ {d.common.add}</button> : null}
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
            {['OPEN', 'PENDING', 'RESOLVED', 'CLOSED'].map((s) => <option key={s} value={s}>{(d.tickets as unknown as Record<string, string>)[`status${s}`]}</option>)}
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
                    <th>{d.tickets.ticketNo}</th>
                    <th>{d.tickets.subject}</th>
                    <th>{d.common.customer}</th>
                    <th>{d.tickets.priority}</th>
                    <th>{d.tickets.assignee}</th>
                    <th>{d.common.status}</th>
                    <th className="text-end">{d.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((t) => (
                    <tr key={t.id}>
                      <td className="num font-bold">{t.ticketNo}</td>
                      <td>
                        <p className="font-bold">{t.subject}</p>
                        <p className="text-xs text-ink-700/60">{dateTimeStr(t.createdAt, locale)} · {t._count.replies} {d.tickets.replies}</p>
                      </td>
                      <td>{t.customer?.name ?? '—'}</td>
                      <td><Badge tone={prioTone(t.priority)}>{(d.tickets as unknown as Record<string, string>)[`priority${t.priority}`]}</Badge></td>
                      <td>{t.assignee?.name ?? d.tickets.unassigned}</td>
                      <td><StatusBadge status={t.status} prefix="tickets.status" d={d} /></td>
                      <td className="text-end"><button className="btn-ghost btn-sm" onClick={() => openDetail(t)}>{d.common.view}</button></td>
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
      <Dialog open={Boolean(detail)} title={`${detail?.ticketNo ?? ''} — ${detail?.subject ?? ''}`} onClose={() => setDetail(null)} wide>
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={detail.status} prefix="tickets.status" d={d} />
              <Badge tone={prioTone(detail.priority)}>{(d.tickets as unknown as Record<string, string>)[`priority${detail.priority}`]}</Badge>
              <span className="tiny-note">{d.common.customer}: {detail.customer?.name ?? '—'} · {d.tickets.assignee}: {detail.assignee?.name ?? d.tickets.unassigned}</span>
            </div>
            <div className="rounded-lg bg-ink-50 p-3 text-sm leading-relaxed">{detail.body}</div>

            <div className="space-y-2" aria-label={d.tickets.replies}>
              {detail.replies.map((r) => (
                <div key={r.id} className="rounded-lg border border-ink-100 p-3">
                  <p className="text-xs font-black text-sanad-700">{r.author?.name ?? '—'} <span className="font-normal text-ink-700/50">· {dateTimeStr(r.createdAt, locale)}</span></p>
                  <p className="mt-1 text-sm leading-relaxed">{r.body}</p>
                </div>
              ))}
            </div>

            {canManage && detail.status !== 'CLOSED' ? (
              <div className="space-y-2">
                <label className="label" htmlFor="reply">{d.tickets.addReply}</label>
                <textarea id="reply" className="textarea" value={reply} onChange={(e) => setReply(e.target.value)} />
                <div className="flex flex-wrap justify-end gap-2">
                  <button className="btn-primary btn-sm" disabled={busy} onClick={sendReply}>{d.tickets.addReply}</button>
                  <button className="btn-ghost btn-sm" disabled={busy} onClick={() => act(detail, 'wait-customer')}>{d.tickets.statusPENDING}</button>
                  <button className="btn-ghost btn-sm" disabled={busy} onClick={() => act(detail, 'resolve')}>{d.tickets.resolveAction}</button>
                  <button className="btn-danger btn-sm" disabled={busy} onClick={() => act(detail, 'close')}>{d.tickets.closeAction}</button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* Create ticket */}
      <Dialog open={createOpen} title={d.common.add} onClose={() => setCreateOpen(false)} wide>
        <div className="space-y-4">
          <Field label={d.common.customer}>
            <select className="select" value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
              <option value="">{d.tickets.customerRequired}</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={d.tickets.subject}>
            <input className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          </Field>
          <Field label={d.tickets.body}>
            <textarea className="textarea" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </Field>
          <Field label={d.tickets.priority}>
            <select className="select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => <option key={p} value={p}>{(d.tickets as unknown as Record<string, string>)[`priority${p}`]}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setCreateOpen(false)}>{d.common.cancel}</button>
          <button className="btn-primary" onClick={saveCreate} disabled={busy}>{busy ? d.common.loading : d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

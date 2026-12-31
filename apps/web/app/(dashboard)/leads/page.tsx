'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { num, dateTimeStr } from '@/lib/format';
import { Dialog, EmptyState, ErrorState, Field, Pagination, StatusBadge, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Lead = { id: string; name: string; email: string | null; phone: string | null; source: string; status: string; score: number; lastTouch: string | null; createdAt: string };
type ListResp = { items: Lead[]; page: number; pageSize: number; total: number };

const emptyForm = { name: '', email: '', phone: '', source: 'WEBSITE', notes: '' };

function scoreTone(score: number): 'green' | 'amber' | 'red' {
  if (score >= 70) return 'green';
  if (score >= 40) return 'amber';
  return 'red';
}

export default function LeadsPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'leads.manage');
  const canAI = hasPerm(meta, 'ai.use');

  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<{ open: boolean; id?: string }>({ open: false });
  const [form, setForm] = useState({ ...emptyForm });

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      const seqData = await apiFetch<ListResp>(`/api/v1/leads?${params}`);
      if (loadSeq.current === seq) setData(seqData);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q, status]);

  useEffect(() => { load(); }, [load]);

  async function rescore() {
    setBusy(true);
    try {
      const res = await apiFetch<{ updated: number }>('/api/v1/leads/rescore', { method: 'POST' });
      toast(`${d.leads.scoringDone} (${res.updated})`);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function convert(l: Lead) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/leads/${l.id}/convert`, { method: 'POST' });
      toast(d.leads.converted);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  function openCreate() { setForm({ ...emptyForm }); setModal({ open: true }); }
  function openEdit(l: Lead) {
    setForm({ name: l.name, email: l.email ?? '', phone: l.phone ?? '', source: l.source, notes: '' });
    setModal({ open: true, id: l.id });
  }

  async function save() {
    if (form.name.trim().length < 2) { toast(d.common.required, 'err'); return; }
    setBusy(true);
    try {
      if (modal.id) {
        await apiFetch(`/api/v1/leads/${modal.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/v1/leads', { method: 'POST', body: JSON.stringify(form) });
      }
      toast(d.common.saved);
      setModal({ open: false });
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function remove(l: Lead) {
    if (!window.confirm(d.common.areYouSure)) return;
    try {
      await apiFetch(`/api/v1/leads/${l.id}`, { method: 'DELETE' });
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
          <h1 className="page-title">{d.leads.title}</h1>
          <p className="page-sub">{d.leads.sub}</p>
        </div>
        <div className="flex gap-2">
          {canAI ? <button className="btn-ghost" onClick={rescore} disabled={busy}>⚡ {d.leads.runScoring}</button> : null}
          {canManage ? <button className="btn-primary" onClick={openCreate}>+ {d.common.add}</button> : null}
        </div>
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
            {['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'].map((s) => <option key={s} value={s}>{(d.leads as unknown as Record<string, string>)[`status${s}`]}</option>)}
          </select>
        </div>
        <p className="pb-2 tiny-note">{d.leads.scoreHint}</p>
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
                    <th>{d.leads.source}</th>
                    <th className="text-end">{d.leads.score}</th>
                    <th>{d.common.status}</th>
                    <th className="text-end">{d.common.date}</th>
                    {canManage ? <th className="text-end">{d.common.actions}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <p className="font-bold">{l.name}</p>
                        <p className="text-xs text-ink-700/60" dir="ltr">{l.email ?? l.phone ?? ''}</p>
                      </td>
                      <td><Badge tone="blue">{(d.leads as unknown as Record<string, string>)[`source${l.source}`]}</Badge></td>
                      <td className="text-end"><Badge tone={scoreTone(l.score)}>{num(l.score, locale)}</Badge></td>
                      <td><StatusBadge status={l.status} prefix="leads.status" d={d} /></td>
                      <td className="text-end text-xs text-ink-700/60">{dateTimeStr(l.lastTouch ?? l.createdAt, locale)}</td>
                      {canManage ? (
                        <td className="text-end">
                          <div className="flex justify-end gap-1.5">
                            {l.status !== 'CONVERTED' ? <button className="btn-ghost btn-sm" disabled={busy} onClick={() => convert(l)}>{d.leads.convertAction}</button> : null}
                            <button className="btn-ghost btn-sm" onClick={() => openEdit(l)}>{d.common.edit}</button>
                            <button className="btn-danger btn-sm" onClick={() => remove(l)}>{d.common.delete}</button>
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

      <Dialog open={modal.open} title={modal.id ? d.common.edit : d.common.add} onClose={() => setModal({ open: false })} wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={d.common.name}>
            <input className="input" value={form.name} onChange={set('name')} />
          </Field>
          <Field label={d.leads.source}>
            <select className="select" value={form.source} onChange={set('source')}>
              {['WEBSITE', 'REFERRAL', 'CAMPAIGN', 'WALK_IN', 'MARKETPLACE'].map((s) => <option key={s} value={s}>{(d.leads as unknown as Record<string, string>)[`source${s}`]}</option>)}
            </select>
          </Field>
          <Field label={d.common.email}>
            <input className="input" dir="ltr" type="email" value={form.email} onChange={set('email')} />
          </Field>
          <Field label={d.common.phone}>
            <input className="input" dir="ltr" value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label={d.common.notes}>
            <textarea className="textarea" value={form.notes} onChange={set('notes')} />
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

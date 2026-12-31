'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, num, dateStr } from '@/lib/format';
import { Dialog, EmptyState, ErrorState, Field, Pagination, StatusBadge, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Opp = {
  id: string; title: string; stage: string; value: number; probability: number;
  expectedClose: string | null; createdAt: string;
  lead: { id: string; name: string } | null;
  customer: { id: string; name: string } | null;
  _count: { quotations: number };
};
type ListResp = { items: Opp[]; page: number; pageSize: number; total: number };

const STAGES = ['NEW', 'DISCOVERY', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];
const emptyForm = { title: '', leadId: '', customerId: '', value: 0, probability: 30, stage: 'NEW', expectedClose: '' };

export default function OpportunitiesPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'opportunities.manage');

  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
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
      if (stage) params.set('stage', stage);
      const seqData = await apiFetch<ListResp>(`/api/v1/opportunities?${params}`);
      if (loadSeq.current === seq) setData(seqData);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q, stage]);

  useEffect(() => { load(); }, [load]);

  async function moveStage(o: Opp, next: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/opportunities/${o.id}`, { method: 'PATCH', body: JSON.stringify({ stage: next }) });
      toast(d.common.saved);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  function openCreate() { setForm({ ...emptyForm }); setModal({ open: true }); }
  function openEdit(o: Opp) {
    setForm({
      title: o.title, leadId: o.lead?.id ?? '', customerId: o.customer?.id ?? '',
      value: o.value, probability: o.probability, stage: o.stage,
      expectedClose: o.expectedClose ? o.expectedClose.slice(0, 10) : '',
    });
    setModal({ open: true, id: o.id });
  }

  async function save() {
    if (form.title.trim().length < 3) { toast(d.common.required, 'err'); return; }
    setBusy(true);
    try {
      if (modal.id) {
        await apiFetch(`/api/v1/opportunities/${modal.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/v1/opportunities', { method: 'POST', body: JSON.stringify(form) });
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

  const set = (k: keyof typeof form, t: 'str' | 'num' = 'str') => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: t === 'num' ? Number(e.target.value) : e.target.value });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.opportunities.title}</h1>
          <p className="page-sub">{d.opportunities.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={openCreate}>+ {d.common.add}</button> : null}
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="q">{d.common.search}</label>
          <input id="q" className="input" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <div className="w-44">
          <label className="label" htmlFor="st">{d.opportunities.stage}</label>
          <select id="st" className="select" value={stage} onChange={(e) => { setStage(e.target.value); setPage(1); }}>
            <option value="">{d.common.all}</option>
            {STAGES.map((s) => <option key={s} value={s}>{(d.opportunities as unknown as Record<string, string>)[`stage${s}`]}</option>)}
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
                    <th>{d.opportunities.title}</th>
                    <th>{d.opportunities.stage}</th>
                    <th className="text-end">{d.opportunities.value}</th>
                    <th className="text-end">{d.opportunities.probability}</th>
                    <th className="text-end">{d.opportunities.expectedClose}</th>
                    {canManage ? <th className="text-end">{d.common.actions}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <p className="font-bold">{o.title}</p>
                        <p className="text-xs text-ink-700/60">{o.lead?.name ?? o.customer?.name ?? '—'}</p>
                      </td>
                      <td><StatusBadge status={o.stage} prefix="opportunities.stage" d={d} /></td>
                      <td className="num text-end font-bold">{money(o.value, locale, meta.tenant?.currency)}</td>
                      <td className="num text-end"><Badge tone="blue">{num(o.probability, locale)}%</Badge></td>
                      <td className="text-end text-xs text-ink-700/60">{dateStr(o.expectedClose, locale)}</td>
                      {canManage ? (
                        <td className="text-end">
                          <div className="flex justify-end gap-1.5">
                            <select
                              className="select w-auto py-1 text-xs"
                              value={o.stage}
                              aria-label={d.opportunities.moveStage}
                              disabled={busy}
                              onChange={(e) => moveStage(o, e.target.value)}
                            >
                              {STAGES.map((s) => <option key={s} value={s}>{(d.opportunities as unknown as Record<string, string>)[`stage${s}`]}</option>)}
                            </select>
                            <button className="btn-ghost btn-sm" onClick={() => openEdit(o)}>{d.common.edit}</button>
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
          <Field label={d.opportunities.titleField}>
            <input className="input" value={form.title} onChange={set('title')} />
          </Field>
          <Field label={d.opportunities.stage}>
            <select className="select" value={form.stage} onChange={set('stage')}>
              {STAGES.map((s) => <option key={s} value={s}>{(d.opportunities as unknown as Record<string, string>)[`stage${s}`]}</option>)}
            </select>
          </Field>
          <Field label={d.opportunities.value}>
            <input className="input num" type="number" min="0" value={form.value} onChange={set('value', 'num')} />
          </Field>
          <Field label={d.opportunities.probability}>
            <input className="input num" type="number" min="0" max="100" value={form.probability} onChange={set('probability', 'num')} />
          </Field>
          <Field label={d.opportunities.expectedClose}>
            <input className="input" type="date" value={form.expectedClose} onChange={set('expectedClose')} />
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

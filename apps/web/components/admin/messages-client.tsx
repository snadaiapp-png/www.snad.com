'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { dateTimeStr } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, Pagination, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Message = {
  id: string; name: string; email: string; phone: string | null; subject: string; body: string;
  locale: string; status: string; delivery: string; deliveryError: string | null; createdAt: string;
};
type Inbox = { items: Message[]; page: number; pageSize: number; total: number; supportEmail: string; smtpConfigured: boolean };

const STATUS_OPTIONS = ['ALL', 'NEW', 'READ', 'RESOLVED', 'ARCHIVED'];
const DELIVERY_OPTIONS = ['ALL', 'SENT', 'PENDING', 'FAILED'];

export default function MessagesClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [data, setData] = useState<Inbox | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('ALL');
  const [delivery, setDelivery] = useState('ALL');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [replying, setReplying] = useState<Message | null>(null);
  const [reply, setReply] = useState({ subject: '', body: '' });

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await apiFetch<Inbox>(`/api/v1/admin/messages?page=${page}&pageSize=12&q=${encodeURIComponent(q)}&status=${status}&delivery=${delivery}`));
    } catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d, page, q, status, delivery]);

  useEffect(() => { load(); }, [load]);

  async function patch(m: Message, data_: Record<string, unknown>) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/messages/${m.id}`, { method: 'PATCH', body: JSON.stringify(data_) });
      toast(d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function sendReply() {
    if (!replying) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ delivery: string; error: string | null }>(`/api/v1/admin/messages/${replying.id}`, {
        method: 'POST', body: JSON.stringify(reply),
      });
      toast(res.delivery === 'SENT' ? ac.replySent : `${ac.replySent} (${res.delivery})`);
      setReplying(null);
      setReply({ subject: '', body: '' });
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  const statusLabel = (s: string) => ({ NEW: ac.statusNEW, READ: ac.statusREAD, RESOLVED: ac.statusRESOLVED, ARCHIVED: ac.statusARCHIVED }[s] ?? s);
  const deliveryLabel = (s: string) => ({ SENT: ac.deliverySENT2, PENDING: ac.deliveryPENDING2, FAILED: ac.deliveryFAILED2 }[s] ?? s);

  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{ac.inboxTitle}</h1>
          {data ? <p className="page-sub" dir="ltr">{data.supportEmail}{data.smtpConfigured ? '' : ` — ${ac.smtpOff}`}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="input w-44" placeholder={d.common.search} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select className="select w-36" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s === 'ALL' ? d.common.all : statusLabel(s)}</option>)}
          </select>
          <select className="select w-36" value={delivery} onChange={(e) => { setDelivery(e.target.value); setPage(1); }}>
            {DELIVERY_OPTIONS.map((s) => <option key={s} value={s}>{s === 'ALL' ? d.common.all : deliveryLabel(s)}</option>)}
          </select>
        </div>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={6} cols={5} /></div>
        : data.items.length === 0 ? <div className="card"><EmptyState title={d.admin.noMessages} /></div>
        : (
          <div className="card overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{d.admin.msgFrom}</th><th>{d.landing.contactSubject}</th><th>{d.common.status}</th>
                  <th>{d.admin.msgDelivery}</th><th className="text-end">{d.common.date}</th><th className="text-end">{d.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <p className="font-bold">{m.name}</p>
                      <p className="text-xs" dir="ltr"><a className="link" href={`mailto:${m.email}`}>{m.email}</a>{m.phone ? ` · ${m.phone}` : ''}</p>
                    </td>
                    <td className="max-w-[20rem]">
                      <p className="font-bold">{m.subject}</p>
                      <p className="line-clamp-2 text-xs text-ink-700/70" title={m.body}>{m.body}</p>
                    </td>
                    <td><Badge tone={m.status === 'NEW' ? 'gold' : m.status === 'READ' ? 'blue' : m.status === 'RESOLVED' ? 'green' : 'gray'}>{statusLabel(m.status)}</Badge></td>
                    <td>
                      <Badge tone={m.delivery === 'SENT' ? 'green' : m.delivery === 'FAILED' ? 'red' : 'amber'}>{deliveryLabel(m.delivery)}</Badge>
                      {m.deliveryError ? <p className="num mt-1 max-w-[12rem] truncate text-[10px] text-ink-700/50" dir="ltr" title={m.deliveryError}>{m.deliveryError}</p> : null}
                    </td>
                    <td className="text-end text-xs text-ink-700/60">{dateTimeStr(m.createdAt, locale)}</td>
                    <td className="text-end">
                      <div className="flex flex-wrap justify-end gap-1">
                        {m.status === 'NEW' ? <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(m, { status: 'READ' })}>{d.admin.markRead}</button> : null}
                        {m.status !== 'RESOLVED' ? <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(m, { status: 'RESOLVED' })}>{ac.resolve}</button> : null}
                        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(m, { retryDelivery: true })}>{ac.retryEmail}</button>
                        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => { setReplying(m); setReply({ subject: `رد: ${m.subject}`, body: '' }); }}>{ac.reply}</button>
                        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(m, { status: 'ARCHIVED' })}>{ac.archive}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </div>
        )}

      <Dialog open={replying !== null} title={ac.reply} onClose={() => setReplying(null)}>
        {replying ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-ink-50 p-3 text-xs text-ink-700">
              <p className="font-bold">{replying.name} &lt;{replying.email}&gt;</p>
              <p className="mt-1 whitespace-pre-wrap">{replying.body}</p>
            </div>
            <Field label={d.landing.contactSubject}><input className="input" value={reply.subject} onChange={(e) => setReply({ ...reply, subject: e.target.value })} /></Field>
            <Field label={ac.replyBody}><textarea className="textarea" value={reply.body} onChange={(e) => setReply({ ...reply, body: e.target.value })} /></Field>
            <button className="btn-primary w-full" disabled={busy || reply.body.trim().length < 2} onClick={sendReply}>{ac.reply}</button>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, dateStr, dateTimeStr } from '@/lib/format';
import { EmptyState, ErrorState, Pagination, StatusBadge, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Invoice = {
  id: string; invoiceNo: string; status: string; total: number; dueDate: string | null; createdAt: string;
  customer: { id: string; name: string } | null;
  order: { orderNo: string } | null;
  quotation: { quoteNo: string } | null;
};
type ListResp = { items: Invoice[]; page: number; pageSize: number; total: number };

export default function InvoicesPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'invoices.manage');

  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      const seqData = await apiFetch<ListResp>(`/api/v1/invoices?${params}`);
      if (loadSeq.current === seq) setData(seqData);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q, status]);

  useEffect(() => { load(); }, [load]);

  async function action(inv: Invoice, act: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/invoices/${inv.id}`, { method: 'PATCH', body: JSON.stringify({ action: act }) });
      toast(act === 'mark-paid' ? d.invoices.markPaidDone : d.invoices.voidDone);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.invoices.title}</h1>
        <p className="page-sub">{d.invoices.sub} · {d.invoices.vatNo}</p>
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
            {['UNPAID', 'PAID', 'OVERDUE', 'VOID'].map((s) => <option key={s} value={s}>{(d.invoices as unknown as Record<string, string>)[`status${s}`]}</option>)}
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
                    <th>{d.invoices.invoiceNo}</th>
                    <th>{d.common.customer}</th>
                    <th>{d.invoices.fromOrder}/{d.invoices.fromQuote}</th>
                    <th className="text-end">{d.common.total}</th>
                    <th className="text-end">{d.invoices.dueDate}</th>
                    <th>{d.common.status}</th>
                    {canManage ? <th className="text-end">{d.common.actions}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((inv) => (
                    <tr key={inv.id}>
                      <td className="num font-bold">{inv.invoiceNo}</td>
                      <td>{inv.customer?.name ?? '—'}</td>
                      <td className="num text-xs text-ink-700/60">{inv.order?.orderNo ?? inv.quotation?.quoteNo ?? '—'}</td>
                      <td className="num text-end font-bold">{money(inv.total, locale, meta.tenant?.currency)}</td>
                      <td className="text-end text-xs">{dateStr(inv.dueDate, locale)}</td>
                      <td><StatusBadge status={inv.status} prefix="invoices.status" d={d} /></td>
                      {canManage ? (
                        <td className="text-end">
                          <div className="flex justify-end gap-1.5">
                            {['UNPAID', 'OVERDUE'].includes(inv.status) ? (
                              <button className="btn-primary btn-sm" disabled={busy} onClick={() => action(inv, 'mark-paid')}>{d.invoices.markPaid}</button>
                            ) : null}
                            {inv.status !== 'PAID' && inv.status !== 'VOID' ? (
                              <button className="btn-danger btn-sm" disabled={busy} onClick={() => action(inv, 'void')}>{d.invoices.voidAction}</button>
                            ) : null}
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
      <p className="tiny-note">{d.common.paymentsOff}</p>
    </div>
  );
}

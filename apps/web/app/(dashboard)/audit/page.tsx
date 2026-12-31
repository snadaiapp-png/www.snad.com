'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { dateTimeStr } from '@/lib/format';
import { EmptyState, ErrorState, Pagination, TableSkeleton, Badge } from '@/components/ui/primitives';

type AuditRow = {
  id: string; action: string; entity: string; entityId: string | null; meta: string | null; ip: string | null; createdAt: string;
  user: { name: string; email: string; role: string } | null;
};
type ListResp = { items: AuditRow[]; page: number; pageSize: number; total: number };

function actionTone(a: string): 'green' | 'blue' | 'amber' | 'red' | 'gray' | 'gold' {
  switch (a) {
    case 'CREATE': return 'green';
    case 'UPDATE': return 'blue';
    case 'STATUS_CHANGE': return 'amber';
    case 'DELETE': case 'LOGIN_FAILED': case 'SECURITY': return 'red';
    case 'AI_ACTION': return 'gold';
    default: return 'gray';
  }
}

export default function AuditPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canView = hasPerm(meta, 'audit.view');
  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const seqData = await apiFetch<ListResp>(`/api/v1/audit?page=${page}&pageSize=20`);
      if (loadSeq.current === seq) setData(seqData);
    } catch {
      setError(d.errors.network);
    }
  }, [d, page]);

  useEffect(() => { load(); }, [load]);

  if (!canView) return <div className="card"><ErrorState message={d.errors['403']} /></div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.audit.title}</h1>
        <p className="page-sub">{d.audit.sub}</p>
      </div>

      <div className="card">
        {error ? <ErrorState message={error} onRetry={load} retryLabel={d.states.retry} />
         : !data ? <TableSkeleton rows={8} cols={5} />
         : data.items.length === 0 ? <EmptyState title={d.states.empty} />
         : (
          <>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{d.audit.action}</th>
                    <th>{d.audit.entity}</th>
                    <th>{d.audit.user}</th>
                    <th>{d.audit.meta}</th>
                    <th>{d.audit.ip}</th>
                    <th className="text-end">{d.common.date}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r) => {
                    let metaStr = r.meta ?? '—';
                    try { if (r.meta) metaStr = JSON.stringify(JSON.parse(r.meta)).slice(0, 80); } catch { /* keep raw */ }
                    return (
                      <tr key={r.id}>
                        <td><Badge tone={actionTone(r.action)}>{(d.audit as unknown as Record<string, string>)[`action${r.action}`] ?? r.action}</Badge></td>
                        <td className="font-bold">{r.entity}{r.entityId ? <span className="num text-xs text-ink-700/50"> · {r.entityId.slice(0, 12)}</span> : null}</td>
                        <td className="text-xs">{r.user?.name ?? '—'}</td>
                        <td className="max-w-56 truncate text-xs" dir="ltr">{metaStr}</td>
                        <td className="num text-xs" dir="ltr">{r.ip ?? '—'}</td>
                        <td className="text-end text-xs text-ink-700/60">{dateTimeStr(r.createdAt, locale)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </>
        )}
      </div>
    </div>
  );
}

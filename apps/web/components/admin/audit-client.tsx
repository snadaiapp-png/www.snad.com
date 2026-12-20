'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { dateTimeStr } from '@/lib/format';
import { Badge, EmptyState, ErrorState, Pagination, TableSkeleton } from '@/components/ui/primitives';

type AuditRow = {
  id: string; action: string; entity: string; entityId: string | null;
  actor: string; meta: string | null; ip: string | null; createdAt: string;
};
type AuditResponse = { items: AuditRow[]; page: number; pageSize: number; total: number };

const ACTIONS = ['ALL', 'LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'CREATE', 'UPDATE', 'DELETE', 'STATUS_CHANGE', 'SECURITY', 'SYSTEM'];

export default function AuditClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [data, setData] = useState<AuditResponse | null>(null);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('ALL');
  const [entity, setEntity] = useState('ALL');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await apiFetch<AuditResponse>(`/api/v1/admin/audit?page=${page}&pageSize=20&action=${action}&entity=${entity}`));
    } catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d, page, action, entity]);

  useEffect(() => { load(); }, [load]);

  const tone = (a: string) => (a === 'LOGIN' || a === 'CREATE' ? 'green' : a === 'LOGIN_FAILED' || a === 'SECURITY' || a === 'DELETE' ? 'red' : a === 'UPDATE' || a === 'STATUS_CHANGE' ? 'blue' : 'gray') as 'green' | 'red' | 'blue' | 'gray';

  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{ac.auditTitle}</h1>
          <p className="page-sub">{ac.rolesSub}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="select w-44" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
            {ACTIONS.map((a) => <option key={a} value={a}>{a === 'ALL' ? d.common.all : a}</option>)}
          </select>
          <input className="input w-44" placeholder={ac.auditEntity} value={entity === 'ALL' ? '' : entity}
            onChange={(e) => { setEntity(e.target.value.trim() || 'ALL'); setPage(1); }} />
        </div>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={10} cols={5} /></div>
        : data.items.length === 0 ? <div className="card"><EmptyState title={d.states.empty} /></div>
        : (
          <div className="card overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{ac.auditAction}</th><th>{ac.auditEntity}</th><th>{ac.auditActor}</th>
                  <th>{ac.auditMeta}</th><th>{ac.auditIp}</th><th className="text-end">{ac.auditTime}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td><Badge tone={tone(r.action)}>{r.action}</Badge></td>
                    <td className="text-xs font-bold">{r.entity}{r.entityId ? <span className="num text-ink-700/40"> · {r.entityId.slice(0, 12)}…</span> : null}</td>
                    <td className="text-xs">{r.actor}</td>
                    <td className="max-w-[16rem]"><span className="num line-clamp-2 text-[10px] text-ink-700/60" dir="ltr">{r.meta ?? '—'}</span></td>
                    <td className="num text-xs text-ink-700/50" dir="ltr">{r.ip ?? '—'}</td>
                    <td className="text-end text-xs text-ink-700/60">{dateTimeStr(r.createdAt, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </div>
        )}
    </div>
  );
}

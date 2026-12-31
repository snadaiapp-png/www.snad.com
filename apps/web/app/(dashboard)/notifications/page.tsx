'use client';

import {useCallback, useEffect, useState, useRef} from 'react';
import Link from 'next/link';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch } from '@/lib/client/api';
import { hasPerm, useSessionMeta } from '@/lib/client/session';
import { dateTimeStr } from '@/lib/format';
import { EmptyState, ErrorState, Pagination, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Notif = {
  id: string; type: string; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string;
  link: string | null; read: boolean; createdAt: string;
};
type ListResp = { items: Notif[]; page: number; pageSize: number; total: number; unread: number };

export default function NotificationsPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canView = hasPerm(meta, 'notifications.view');
  const [data, setData] = useState<ListResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const seqData = await apiFetch<ListResp>(`/api/v1/notifications?page=${page}&pageSize=15`);
      if (loadSeq.current === seq) setData(seqData);
    } catch {
      setError(d.errors.network);
    }
  }, [d, page]);

  useEffect(() => { load(); }, [load]);

  async function markRead(n: Notif) {
    if (n.read) return;
    await apiFetch(`/api/v1/notifications/${n.id}`, { method: 'PATCH' });
    await load();
  }

  async function markAll() {
    await apiFetch('/api/v1/notifications/read-all', { method: 'POST' });
    toast(d.common.saved);
    await load();
  }

  if (!canView) return <div className="card"><ErrorState message={d.errors['403']} /></div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.notifications.title}</h1>
          <p className="page-sub">{d.notifications.sub}</p>
        </div>
        {data && data.unread > 0 ? (
          <button className="btn-ghost" onClick={markAll}>{d.notifications.markAllRead} ({data.unread})</button>
        ) : null}
      </div>

      <div className="card">
        {error ? <ErrorState message={error} onRetry={load} retryLabel={d.states.retry} />
         : !data ? <TableSkeleton rows={6} cols={3} />
         : data.items.length === 0 ? <EmptyState title={d.notifications.empty} />
         : (
          <>
            <ul className="divide-y divide-ink-100">
              {data.items.map((n) => (
                <li key={n.id} className={`flex items-start gap-3 px-5 py-4 ${n.read ? '' : 'bg-sanad-50/50'}`}>
                  <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-ink-100' : 'bg-sanad-500'}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-ink-900">
                      {locale === 'en' ? n.titleEn : n.titleAr}
                      <span className="badge-gray ms-2 align-middle">{(d.notifications as unknown as Record<string, string>)[`type${n.type}`]}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-ink-700/70">{locale === 'en' ? n.bodyEn : n.bodyAr}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                      <span className="num text-ink-700/50">{dateTimeStr(n.createdAt, locale)}</span>
                      {n.link ? <Link href={n.link} className="link">{d.common.view}</Link> : null}
                      {!n.read ? <button className="link" onClick={() => markRead(n)}>{d.notifications.markRead}</button> : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </>
        )}
      </div>
    </div>
  );
}

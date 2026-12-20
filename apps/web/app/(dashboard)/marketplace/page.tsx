'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { dateTimeStr } from '@/lib/format';
import { Badge, EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Integration = {
  id: string; key: string; category: string; nameAr: string; nameEn: string; descAr: string; descEn: string; enabled: boolean;
  events: { id: string; message: string; direction: string; createdAt: string }[];
};

export default function MarketplacePage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'marketplace.manage');

  const [items, setItems] = useState<Integration[] | null>(null);
  const [paymentsMode, setPaymentsMode] = useState('OFF');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<{ items: Integration[]; paymentsMode: string }>('/api/v1/integrations');
      setItems(res.items);
      setPaymentsMode(res.paymentsMode);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function toggle(integ: Integration) {
    setBusy(integ.key);
    try {
      await apiFetch('/api/v1/integrations', { method: 'PATCH', body: JSON.stringify({ key: integ.key, enabled: !integ.enabled }) });
      toast(d.common.saved);
      await load();
    } catch (e) {
      const code = errCode(e);
      toast(code === 'PAYMENTS_OFF' ? d.marketplace.paymentsBlocked : d.common.savedFailed, 'err');
    } finally {
      setBusy(null);
    }
  }

  if (error) return <div className="card"><ErrorState message={error} onRetry={load} retryLabel={d.states.retry} /></div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.marketplace.title}</h1>
        <p className="page-sub">{d.marketplace.sub}</p>
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700">
          {d.marketplace.sandboxNote} · PAYMENTS={paymentsMode}
        </p>
      </div>

      {!items ? <TableSkeleton rows={4} cols={3} />
       : items.length === 0 ? <EmptyState title={d.states.empty} />
       : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((it) => (
            <div key={it.id} className="card-p flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-ink-900">{locale === 'en' ? it.nameEn : it.nameAr}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-700/70">{locale === 'en' ? it.descEn : it.descAr}</p>
                </div>
                <Badge tone={it.enabled ? 'green' : 'gray'}>{it.enabled ? d.marketplace.enabled : d.marketplace.disabled}</Badge>
              </div>
              <p className="tiny-note mt-2">{it.category}</p>

              {it.events.length > 0 ? (
                <div className="mt-3 space-y-1.5 rounded-lg bg-ink-50 p-3">
                  <p className="text-[10px] font-black uppercase tracking-wide text-ink-700/50">{d.marketplace.events}</p>
                  {it.events.map((ev) => (
                    <p key={ev.id} className="text-xs text-ink-700">
                      <span className="num text-ink-700/50">{dateTimeStr(ev.createdAt, locale)}</span> — {ev.message}
                    </p>
                  ))}
                </div>
              ) : null}

              {canManage && it.category !== 'PAYMENTS_RELATED' ? (
                <button
                  className={`mt-4 w-full ${it.enabled ? 'btn-ghost' : 'btn-primary'}`}
                  disabled={busy === it.key}
                  onClick={() => toggle(it)}
                >
                  {it.enabled ? d.marketplace.disable : d.marketplace.enable}
                </button>
              ) : it.category === 'PAYMENTS_RELATED' ? (
                <button className="btn-ghost mt-4 w-full cursor-not-allowed" disabled>{d.marketplace.paymentsBlocked}</button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

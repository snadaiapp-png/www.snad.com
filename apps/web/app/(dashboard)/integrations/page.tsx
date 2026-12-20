'use client';

import { useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { dateTimeStr } from '@/lib/format';
import { Badge, EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';

type Integration = {
  id: string; key: string; category: string; nameAr: string; nameEn: string; descAr: string; descEn: string; enabled: boolean;
  events: { id: string; message: string; direction: string; createdAt: string }[];
};

export default function IntegrationsPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canView = hasPerm(meta, 'integrations.view');
  const [items, setItems] = useState<Integration[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ items: Integration[] }>('/api/v1/integrations')
      .then((r) => setItems(r.items))
      .catch(() => setError(d.errors.network));
  }, [d]);

  if (!canView) return <div className="card"><ErrorState message={d.errors['403']} /></div>;

  const active = (items ?? []).filter((i) => i.enabled);
  const inactive = (items ?? []).filter((i) => !i.enabled);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.integrations.title}</h1>
        <p className="page-sub">{d.integrations.sub}</p>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
       : !items ? <TableSkeleton rows={4} cols={3} />
       : (
        <>
          {active.length === 0 ? <EmptyState title={d.states.empty} hint={d.marketplace.noEvents} /> : (
            <div className="grid gap-4 md:grid-cols-2">
              {active.map((it) => (
                <section key={it.id} className="card-p">
                  <div className="flex items-center justify-between">
                    <h3 className="font-extrabold text-ink-900">{locale === 'en' ? it.nameEn : it.nameAr}</h3>
                    <Badge tone="green">{d.marketplace.enabled}</Badge>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    {it.events.length === 0 ? <p className="tiny-note">{d.marketplace.noEvents}</p> : it.events.map((ev) => (
                      <p key={ev.id} className="flex items-center gap-2 text-xs text-ink-700">
                        <Badge tone={ev.direction === 'OUT' ? 'blue' : 'gold'}>{ev.direction === 'OUT' ? d.integrations.directionOUT : d.integrations.directionIN}</Badge>
                        <span className="flex-1">{ev.message}</span>
                        <span className="num text-ink-700/50">{dateTimeStr(ev.createdAt, locale)}</span>
                      </p>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
          {inactive.length > 0 ? (
            <section className="card-p">
              <h3 className="font-extrabold text-ink-900">{d.marketplace.disabled}</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {inactive.map((it) => (
                  <span key={it.id} className="chip">{locale === 'en' ? it.nameEn : it.nameAr}</span>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

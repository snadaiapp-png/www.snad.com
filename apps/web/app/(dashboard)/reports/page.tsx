'use client';

import { useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, num, dateTimeStr } from '@/lib/format';
import { EmptyState, ErrorState, StatusBadge, TableSkeleton } from '@/components/ui/primitives';

type Reports = {
  salesByDay: { day: string; total: number }[];
  topProducts: { id: string; nameAr: string; nameEn: string; qty: number; revenue: number }[];
  byChannel: { channel: string; total: number; count: number }[];
  byStatus: { status: string; count: number }[];
  topCustomers: { id: string | null; name: string; total: number; orders: number }[];
  quotes: { total: number; sent: number; accepted: number; rate: number };
  generatedAt: string;
};

function BarList({ rows, format }: { rows: { label: string; value: number; hint?: string }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-ink-700">{r.label}</span>
            <span className="num text-ink-700/60">{format(r.value)}{r.hint ? ` · ${r.hint}` : ''}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-ink-100">
            <div className="h-2 rounded-full bg-sanad-500" style={{ width: `${Math.round((r.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function ReportsPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canView = hasPerm(meta, 'reports.view');
  const [data, setData] = useState<Reports | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Reports>('/api/v1/reports').then(setData).catch(() => setError(d.errors.network));
  }, [d]);

  if (!canView) return <div className="card"><ErrorState message={d.errors['403']} /></div>;
  if (error) return <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>;
  if (!data) return <div className="card"><TableSkeleton rows={8} cols={4} /></div>;

  const cur = meta.tenant?.currency ?? 'SAR';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="page-title">{d.reports.title}</h1>
          <p className="page-sub">{d.reports.sub}</p>
        </div>
        <p className="tiny-note">{d.reports.generatedAt}: {dateTimeStr(data.generatedAt, locale)}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card-p" aria-label={d.reports.salesByDay}>
          <h2 className="mb-4 font-extrabold text-ink-900">{d.reports.salesByDay}</h2>
          {data.salesByDay.length === 0 ? <EmptyState title={d.dashboard.noData} /> : (
            <BarList rows={data.salesByDay.map((s) => ({ label: s.day, value: s.total }))} format={(v) => money(v, locale, cur)} />
          )}
        </section>

        <section className="card-p" aria-label={d.reports.topProducts}>
          <h2 className="mb-4 font-extrabold text-ink-900">{d.reports.topProducts}</h2>
          {data.topProducts.length === 0 ? <EmptyState title={d.dashboard.noData} /> : (
            <BarList
              rows={data.topProducts.map((p) => ({ label: locale === 'en' ? p.nameEn : p.nameAr, value: p.revenue, hint: `${num(p.qty, locale)} ${d.common.qty}` }))}
              format={(v) => money(v, locale, cur)}
            />
          )}
        </section>

        <section className="card-p" aria-label={d.reports.salesByChannel}>
          <h2 className="mb-4 font-extrabold text-ink-900">{d.reports.salesByChannel}</h2>
          <BarList
            rows={data.byChannel.map((c) => ({ label: (d.orders as unknown as Record<string, string>)[`channel${c.channel}`] ?? c.channel, value: c.total, hint: `${num(c.count, locale)} ${d.orders.title}` }))}
            format={(v) => money(v, locale, cur)}
          />
        </section>

        <section className="card-p" aria-label={d.reports.ordersByStatus}>
          <h2 className="mb-4 font-extrabold text-ink-900">{d.reports.ordersByStatus}</h2>
          <ul className="flex flex-wrap gap-2">
            {data.byStatus.map((s) => (
              <li key={s.status} className="rounded-lg border border-ink-100 px-3 py-2">
                <StatusBadge status={s.status} prefix="orders.status" d={d} />
                <span className="num ms-2 font-black">{num(s.count, locale)}</span>
              </li>
            ))}
          </ul>
          <h2 className="mb-3 mt-6 font-extrabold text-ink-900">{d.reports.quotesConversion}</h2>
          <div className="flex items-center gap-4">
            <p className="num text-3xl font-black text-sanad-700">{num(data.quotes.rate, locale)}%</p>
            <p className="tiny-note">
              {d.quotations.title}: {num(data.quotes.total, locale)} · {d.quotations.statusSENT}: {num(data.quotes.sent, locale)} · {d.quotations.statusACCEPTED}: {num(data.quotes.accepted, locale)}
            </p>
          </div>
        </section>

        <section className="card-p lg:col-span-2" aria-label={d.reports.topCustomers}>
          <h2 className="mb-4 font-extrabold text-ink-900">{d.reports.topCustomers}</h2>
          {data.topCustomers.length === 0 ? <EmptyState title={d.dashboard.noData} /> : (
            <BarList
              rows={data.topCustomers.map((c) => ({ label: c.name, value: c.total, hint: `${num(c.orders, locale)} ${d.orders.title}` }))}
              format={(v) => money(v, locale, cur)}
            />
          )}
        </section>
      </div>
    </div>
  );
}

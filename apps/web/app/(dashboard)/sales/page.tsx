'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, num } from '@/lib/format';
import { EmptyState, ErrorState, StatusBadge, TableSkeleton, KpiCard } from '@/components/ui/primitives';

type Reports = {
  salesByDay: { day: string; total: number }[];
  byChannel: { channel: string; total: number; count: number }[];
  byStatus: { status: string; count: number }[];
  quotes: { total: number; sent: number; accepted: number; rate: number };
};

export default function SalesPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canView = hasPerm(meta, 'quotations.view') || hasPerm(meta, 'invoices.view');
  const [data, setData] = useState<Reports | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Reports>('/api/v1/reports').then(setData).catch(() => setError(d.errors.network));
  }, [d]);

  if (!canView) return <div className="card"><ErrorState message={d.errors['403']} /></div>;
  if (error) return <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>;
  if (!data) return <div className="card"><TableSkeleton rows={6} cols={4} /></div>;

  const cur = meta.tenant?.currency ?? 'SAR';
  const totalSales = data.salesByDay.reduce((s, x) => s + x.total, 0);
  const openOrders = data.byStatus.filter((s) => ['NEW', 'CONFIRMED', 'SHIPPED'].includes(s.status)).reduce((s, x) => s + x.count, 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.nav.sales}</h1>
        <p className="page-sub">{d.orders.sub}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label={d.reports.salesByDay} value={money(totalSales, locale, cur)} hint="14 days" />
        <KpiCard label={d.dashboard.kpiOrdersOpen} value={num(openOrders, locale)} />
        <KpiCard label={d.quotations.title} value={num(data.quotes.total, locale)} hint={`${d.quotations.statusSENT}: ${num(data.quotes.sent, locale)}`} />
        <KpiCard label={d.reports.quotesConversion} value={`${num(data.quotes.rate, locale)}%`} tone="ok" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {[['/orders', d.nav.orders], ['/quotations', d.nav.quotations], ['/invoices', d.nav.invoices]].map(([href, label]) => (
          <Link key={href} href={href} className="card-p flex items-center justify-between transition-colors hover:border-sanad-400">
            <span className="font-extrabold text-ink-900">{label}</span>
            <span aria-hidden className="text-sanad-600">→</span>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card-p">
          <h2 className="mb-3 font-extrabold text-ink-900">{d.reports.salesByChannel}</h2>
          <ul className="space-y-2">
            {data.byChannel.map((c) => (
              <li key={c.channel} className="flex items-center justify-between rounded-lg border border-ink-100 px-3 py-2 text-sm">
                <span>{(d.orders as unknown as Record<string, string>)[`channel${c.channel}`]}</span>
                <span className="num font-black">{money(c.total, locale, cur)}</span>
              </li>
            ))}
          </ul>
          {data.byChannel.length === 0 ? <EmptyState title={d.dashboard.noData} /> : null}
        </section>
        <section className="card-p">
          <h2 className="mb-3 font-extrabold text-ink-900">{d.reports.ordersByStatus}</h2>
          <ul className="flex flex-wrap gap-2">
            {data.byStatus.map((s) => (
              <li key={s.status} className="rounded-lg border border-ink-100 px-3 py-2 text-sm">
                <StatusBadge status={s.status} prefix="orders.status" d={d} />
                <span className="num ms-2 font-black">{num(s.count, locale)}</span>
              </li>
            ))}
          </ul>
          {data.byStatus.length === 0 ? <EmptyState title={d.dashboard.noData} /> : null}
        </section>
      </div>
    </div>
  );
}

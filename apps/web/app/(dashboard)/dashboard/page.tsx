'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch } from '@/lib/client/api';
import { money, num, dateTimeStr } from '@/lib/format';
import { KpiCard, StatusBadge, TableSkeleton, ErrorState, EmptyState } from '@/components/ui/primitives';
import { useSessionMeta } from '@/lib/client/session';

type Dash = {
  kpis: { sales7: number; orders7: number; openOrders: number; pipeline: number; pipelineCount: number; wonValue: number; openTickets: number; unpaid: number; unpaidCount: number; overdueCount: number; newLeads: number };
  recentOrders: { id: string; orderNo: string; status: string; total: number; createdAt: string; customer: { name: string } | null }[];
  pipelineByStage: { stage: string; value: number; count: number }[];
  insights: { severity: string; ar: string; en: string; link?: string }[];
  forecast: { avgDaily: number; trendPct: number; next7: number; basisDays: number };
};

const STAGE_ORDER = ['NEW', 'DISCOVERY', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];

export default function DashboardPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const currency = meta.tenant?.currency;
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await apiFetch<Dash>('/api/v1/dashboard'));
    } catch (e) {
      setError(d.errors.network);
    }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  if (error) return <div className="card"><ErrorState message={error} onRetry={load} retryLabel={d.states.retry} /></div>;
  if (!data) return <div className="card"><TableSkeleton rows={6} cols={4} /></div>;

  const k = data.kpis;
  const maxStage = Math.max(1, ...data.pipelineByStage.map((s) => s.value));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{d.dashboard.title}</h1>
        <p className="page-sub">{d.dashboard.sub}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard label={d.dashboard.kpiSalesToday} value={money(k.sales7, locale, currency)} hint={`${num(k.orders7, locale)} orders / 7d`} />
        <KpiCard label={d.dashboard.kpiOrdersOpen} value={num(k.openOrders, locale)} />
        <KpiCard label={d.dashboard.kpiPipeline} value={money(k.pipeline, locale, currency)} hint={`${num(k.pipelineCount, locale)} opportunities`} />
        <KpiCard label={d.dashboard.kpiUnpaid} value={money(k.unpaid, locale, currency)} hint={`${num(k.unpaidCount, locale)} invoices`} tone={k.unpaidCount > 0 ? 'warn' : undefined} />
        <KpiCard label={d.dashboard.kpiOpenTickets} value={num(k.openTickets, locale)} tone={k.openTickets > 0 ? 'warn' : undefined} />
        <KpiCard label={d.dashboard.kpiNewLeads} value={num(k.newLeads, locale)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2" aria-label={d.dashboard.recentOrders}>
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="font-extrabold text-ink-900">{d.dashboard.recentOrders}</h2>
            <Link href="/orders" className="link text-xs">{d.dashboard.viewAll}</Link>
          </div>
          {data.recentOrders.length === 0 ? (
            <EmptyState title={d.states.empty} hint={d.states.emptyHint} />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{d.orders.orderNo}</th>
                    <th>{d.common.customer}</th>
                    <th>{d.common.status}</th>
                    <th className="text-end">{d.common.total}</th>
                    <th className="text-end">{d.common.date}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="num font-bold">{o.orderNo}</td>
                      <td>{o.customer?.name ?? '—'}</td>
                      <td><StatusBadge status={o.status} prefix="orders.status" d={d} /></td>
                      <td className="num text-end font-bold">{money(o.total, locale, currency)}</td>
                      <td className="text-end text-xs text-ink-700/60">{dateTimeStr(o.createdAt, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card p-5" aria-label={d.dashboard.insightsTitle}>
          <h2 className="font-extrabold text-ink-900">{d.dashboard.insightsTitle}</h2>
          <p className="tiny-note mb-3">{d.dashboard.insightsSub}</p>
          <div className="space-y-2.5">
            {data.insights.length === 0 ? (
              <p className="tiny-note">{d.ai.disclaimer}</p>
            ) : data.insights.map((ins, i) => (
              <div key={i} className={`rounded-lg border p-3 text-xs leading-relaxed ${
                ins.severity === 'WARN' ? 'border-amber-200 bg-amber-50 text-amber-800'
                : ins.severity === 'GOOD' ? 'border-sanad-200 bg-sanad-50 text-sanad-800'
                : 'border-ink-100 bg-ink-50 text-ink-700'}`}>
                {locale === 'en' ? ins.en : ins.ar}
                {ins.link ? <Link href={ins.link} className="link ms-1">{d.dashboard.viewAll}</Link> : null}
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5" aria-label={d.dashboard.pipelineByStage}>
          <h2 className="font-extrabold text-ink-900">{d.dashboard.pipelineByStage}</h2>
          <div className="mt-4 space-y-3">
            {STAGE_ORDER.map((stage) => {
              const s = data.pipelineByStage.find((x) => x.stage === stage);
              return (
                <div key={stage}>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-ink-700">{(d.opportunities as unknown as Record<string, string>)[`stage${stage}`]}</span>
                    <span className="num text-ink-700/60">{money(s?.value ?? 0, locale, currency)} · {num(s?.count ?? 0, locale)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-ink-100">
                    <div className="h-2 rounded-full bg-sanad-500" style={{ width: `${Math.round(((s?.value ?? 0) / maxStage) * 100)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card p-5" aria-label={d.dashboard.forecast}>
          <h2 className="font-extrabold text-ink-900">{d.dashboard.forecast}</h2>
          {data.forecast.basisDays < 2 ? (
            <EmptyState title={d.dashboard.noData} />
          ) : (
            <>
              <p className="kpi-value mt-4 num">{money(data.forecast.next7, locale, currency)}</p>
              <p className="tiny-note">
                {d.dashboard.forecastValue} · avg {money(data.forecast.avgDaily, locale, currency)}/day · trend {data.forecast.trendPct >= 0 ? '+' : ''}{num(data.forecast.trendPct, locale)}%
              </p>
              <div className="mt-4 rounded-lg bg-sanad-50 p-3 text-xs leading-relaxed text-sanad-800">
                {d.ai.disclaimer}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

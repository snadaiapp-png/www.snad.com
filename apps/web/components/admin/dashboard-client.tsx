'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { num, dateTimeStr } from '@/lib/format';
import { KpiCard, TableSkeleton, ErrorState, Badge } from '@/components/ui/primitives';

type Overview = {
  stats: {
    tenants: number; users: number; siteEditors: number; orders: number; tickets: number; invoices: number;
    messagesNew: number; messagesTotal: number; pages: number; pagesPublished: number;
    mediaCount: number; plansPublished: number; socialLinks: number;
  };
  email: { smtpConfigured: boolean; lastSend: { status: string; at: string; to: string } | null };
  auditRecent: { id: string; action: string; entity: string; entityId: string | null; actor: string; createdAt: string; meta: string | null }[];
  governance: { deploymentGate: string; production: string; payments: string };
  isSuper: boolean;
};

export default function DashboardClient({ d, locale, isSuper }: { d: Dict; locale: string; isSuper: boolean }) {
  const ac = d.ac;
  const rtl = locale === 'ar';
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await apiFetch<Overview>('/api/v1/admin/overview')); }
    catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  if (error) return <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>;
  if (!data) return <div className="card"><TableSkeleton rows={6} cols={5} /></div>;

  const s = data.stats;
  const quick = [
    { href: '/admin/content', label: ac.navContent, show: true },
    { href: '/admin/media', label: ac.navMedia, show: true },
    { href: '/admin/pricing', label: ac.navPricing, show: isSuper },
    { href: '/admin/messages', label: ac.navMessages, show: true },
    { href: '/admin/email', label: ac.navEmail, show: true },
    { href: '/admin/social', label: ac.navSocial, show: true },
  ].filter((q) => q.show);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{ac.center}</h1>
        <p className="page-sub">{ac.centerSub}</p>
      </div>

      {/* Governance flags — always visible */}
      <div className="flex flex-wrap gap-2">
        <span className="badge-red num">{data.governance.deploymentGate}</span>
        <span className="badge-red num">PRODUCTION={data.governance.production}</span>
        <span className="badge-amber num">PAYMENTS={data.governance.payments}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card-p"><KpiCard label={ac.dashNewMessages} value={num(s.messagesNew, locale)} hint={`${num(s.messagesTotal, locale)} ${ac.navMessages}`} /></div>
        <div className="card-p"><KpiCard label={ac.dashPages} value={`${num(s.pagesPublished, locale)} / ${num(s.pages, locale)}`} hint={ac.dashPublished} /></div>
        <div className="card-p"><KpiCard label={ac.dashMedia} value={num(s.mediaCount, locale)} /></div>
        <div className="card-p"><KpiCard label={ac.dashPlans} value={num(s.plansPublished, locale)} hint={`${num(s.socialLinks, locale)} ${ac.dashSocial}`} /></div>
      </div>

      {/* Email status */}
      <section className="card">
        <div className="ac-section-title">
          <h2 className="font-extrabold text-ink-900">{ac.dashEmailStatus}</h2>
          <Link href="/admin/email" className="link text-xs">{ac.navEmail} →</Link>
        </div>
        <div className="px-5 py-4">
          {data.email.smtpConfigured ? (
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="green">{ac.connected}</Badge>
              <span className="tiny-note">{ac.dashLastSend}: {data.email.lastSend ? dateTimeStr(data.email.lastSend.at, locale) : '—'}</span>
              {data.email.lastSend ? <Badge tone={data.email.lastSend.status === 'SENT' ? 'green' : data.email.lastSend.status === 'FAILED' ? 'red' : 'amber'}>{data.email.lastSend.status}</Badge> : null}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="amber">{ac.notConnected}</Badge>
              <span className="tiny-note">{ac.dashSmtpOff}</span>
            </div>
          )}
        </div>
      </section>

      {/* Quick actions */}
      <section className="card">
        <div className="ac-section-title"><h2 className="font-extrabold text-ink-900">{ac.dashQuick}</h2></div>
        <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
          {quick.map((q) => (
            <Link key={q.href} href={q.href} className="flex items-center justify-between rounded-xl border border-ink-100 px-4 py-3 text-sm font-bold text-ink-700 transition hover:border-sanad-400 hover:bg-sanad-50/40">
              {q.label}
              <span aria-hidden>{rtl ? '←' : '→'}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Recent audit */}
      <section className="card">
        <div className="ac-section-title">
          <h2 className="font-extrabold text-ink-900">{ac.dashRecentAudit}</h2>
          {isSuper ? <Link href="/admin/audit" className="link text-xs">{ac.navAudit} →</Link> : null}
        </div>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>{ac.auditAction}</th><th>{ac.auditEntity}</th><th>{ac.auditActor}</th><th className="text-end">{ac.auditTime}</th></tr></thead>
            <tbody>
              {data.auditRecent.map((a) => (
                <tr key={a.id}>
                  <td><Badge tone={a.action === 'LOGIN' || a.action === 'CREATE' ? 'green' : a.action === 'LOGIN_FAILED' || a.action === 'SECURITY' ? 'red' : 'blue'}>{a.action}</Badge></td>
                  <td className="text-xs">{a.entity}{a.entityId ? <span className="text-ink-700/40"> · {a.entityId.slice(0, 10)}…</span> : null}</td>
                  <td className="text-xs">{a.actor}</td>
                  <td className="text-end text-xs text-ink-700/60">{dateTimeStr(a.createdAt, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {!isSuper ? <p className="tiny-note">{ac.editorOnly}</p> : null}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { num, dateTimeStr } from '@/lib/format';
import { Badge, KpiCard, TableSkeleton, ErrorState, EmptyState } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';

type AdminData = {
  stats: { tenants: number; users: number; orders: number; tickets: number; invoices: number };
  tenants: { id: string; name: string; slug: string; plan: string; status: string; createdAt: string; usersCount: number; ordersCount: number }[];
  governance: { deploymentGate: string; production: string; payments: string };
};

type InboxMessage = {
  id: string; name: string; email: string; phone: string | null; subject: string; body: string;
  status: string; delivery: string; deliveryError: string | null; createdAt: string;
};

export default function AdminClient({ d, locale, adminName }: { d: Dict; locale: string; adminName: string }) {
  const rtl = locale === 'ar';
  const router = useRouter();
  const [data, setData] = useState<AdminData | null>(null);
  const [inbox, setInbox] = useState<{ messages: InboxMessage[]; supportEmail: string; smtpConfigured: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await apiFetch<AdminData>('/api/v1/admin/tenants'));
    } catch (e) {
      const code = errCode(e);
      setError(code === 'FORBIDDEN:admin.platform' || code === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network);
    }
  }, [d]);

  const loadInbox = useCallback(async () => {
    try {
      setInbox(await apiFetch<{ messages: InboxMessage[]; supportEmail: string; smtpConfigured: boolean }>('/api/v1/admin/messages'));
    } catch {
      setInbox(null); // inbox is supplementary — tenants panel stays usable
    }
  }, []);

  useEffect(() => { load(); loadInbox(); }, [load, loadInbox]);

  async function markRead(m: InboxMessage) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/messages/${m.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'READ' }) });
      toast(d.common.saved);
      await loadInbox();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function toggleTenant(t: { id: string; name: string }, action: 'suspend' | 'activate') {
    if (action === 'suspend' && !window.confirm(d.admin.suspendWarn)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/tenants/${t.id}`, { method: 'PATCH', body: JSON.stringify({ action }) });
      toast(d.common.saved);
      await load();
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  function switchLocale() {
    document.cookie = `sanad_locale=${rtl ? 'en' : 'ar'};path=/;max-age=31536000`;
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-ink-900 text-white" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="border-b border-white/10">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <BrandLogo height={36} priority />
            <div>
              <p className="text-sm font-black">{d.admin.title}</p>
              <p className="text-[10px] font-bold uppercase tracking-widest text-white/50">{adminName}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={switchLocale} className="chip">{rtl ? 'English' : 'العربية'}</button>
            <button onClick={logout} className="btn-ghost btn-sm">{d.nav.logout}</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <h1 className="text-2xl font-black">{d.admin.title}</h1>
        <p className="mt-1 text-sm text-white/60">{d.admin.sub}</p>

        {error ? <div className="card mt-6"><ErrorState message={error} retryLabel={d.states.retry} /></div>
         : !data ? <div className="card mt-6"><TableSkeleton rows={6} cols={5} /></div>
         : (
          <div className="mt-6 space-y-6 text-ink-800">
            {/* Governance flags */}
            <div className="flex flex-wrap gap-2">
              <span className="badge-red num">{data.governance.deploymentGate}</span>
              <span className="badge-red num">PRODUCTION={data.governance.production}</span>
              <span className="badge-amber num">PAYMENTS={data.governance.payments}</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <div className="card-p"><KpiCard label={d.admin.totalTenants} value={num(data.stats.tenants, locale)} /></div>
              <div className="card-p"><KpiCard label={d.users.title} value={num(data.stats.users, locale)} /></div>
              <div className="card-p"><KpiCard label={d.admin.totalOrders} value={num(data.stats.orders, locale)} /></div>
              <div className="card-p"><KpiCard label={d.admin.totalTickets} value={num(data.stats.tickets, locale)} /></div>
              <div className="card-p"><KpiCard label={d.invoices.title} value={num(data.stats.invoices, locale)} /></div>
            </div>

            <section className="card" aria-label={d.admin.tenants}>
              <div className="border-b border-ink-100 px-5 py-4">
                <h2 className="font-extrabold text-ink-900">{d.admin.tenants}</h2>
              </div>
              {data.tenants.length === 0 ? <EmptyState title={d.states.empty} /> : (
                <div className="overflow-x-auto">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>{d.settings.tenantName}</th>
                        <th>{d.settings.slug}</th>
                        <th>{d.settings.plan}</th>
                        <th className="text-end">{d.users.title}</th>
                        <th className="text-end">{d.admin.totalOrders}</th>
                        <th>{d.common.status}</th>
                        <th className="text-end">{d.common.date}</th>
                        <th className="text-end">{d.common.actions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.tenants.map((t) => (
                        <tr key={t.id}>
                          <td className="font-bold">{t.name}</td>
                          <td className="num text-xs" dir="ltr">{t.slug}</td>
                          <td><Badge tone="gold">{t.plan}</Badge></td>
                          <td className="num text-end">{num(t.usersCount, locale)}</td>
                          <td className="num text-end">{num(t.ordersCount, locale)}</td>
                          <td>
                            <Badge tone={t.status === 'ACTIVE' ? 'green' : 'red'}>
                              {t.status === 'ACTIVE' ? d.admin.active : d.admin.suspended}
                            </Badge>
                          </td>
                          <td className="text-end text-xs text-ink-700/60">{dateTimeStr(t.createdAt, locale)}</td>
                          <td className="text-end">
                            {t.status === 'ACTIVE' ? (
                              <button className="btn-danger btn-sm" disabled={busy} onClick={() => toggleTenant(t, 'suspend')}>{d.admin.suspendTenant}</button>
                            ) : (
                              <button className="btn-primary btn-sm" disabled={busy} onClick={() => toggleTenant(t, 'activate')}>{d.admin.activateTenant}</button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Website message inbox — snad.ai.app@gmail.com */}
            <section className="card" aria-label={d.admin.messages}>
              <div className="border-b border-ink-100 px-5 py-4">
                <h2 className="font-extrabold text-ink-900">{d.admin.messages}</h2>
                {inbox ? (
                  <p className="mt-1 text-xs font-bold text-ink-700/60" dir="ltr">{inbox.supportEmail}{inbox.smtpConfigured ? '' : ' — SMTP PENDING'}</p>
                ) : null}
                <p className="mt-1 text-xs text-ink-700/60">{d.admin.messagesSub}</p>
              </div>
              {!inbox || inbox.messages.length === 0 ? (
                <EmptyState title={d.admin.noMessages} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>{d.admin.msgFrom}</th>
                        <th>{d.admin.msgContact}</th>
                        <th>{d.landing.contactSubject}</th>
                        <th>{d.landing.contactMessage}</th>
                        <th>{d.admin.msgDelivery}</th>
                        <th>{d.common.status}</th>
                        <th className="text-end">{d.common.date}</th>
                        <th className="text-end">{d.common.actions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inbox.messages.map((m) => (
                        <tr key={m.id}>
                          <td className="font-bold">{m.name}</td>
                          <td className="text-xs" dir="ltr">
                            <a href={`mailto:${m.email}`} className="link">{m.email}</a>
                            {m.phone ? <span className="block text-ink-700/50">{m.phone}</span> : null}
                          </td>
                          <td>{m.subject}</td>
                          <td className="max-w-[16rem]"><span className="line-clamp-2 text-xs text-ink-700/80" title={m.body}>{m.body}</span></td>
                          <td>
                            <Badge tone={m.delivery === 'SENT' ? 'green' : m.delivery === 'FAILED' ? 'red' : 'amber'}>
                              {m.delivery === 'SENT' ? d.admin.deliverySENT : m.delivery === 'FAILED' ? d.admin.deliveryFAILED : d.admin.deliveryPENDING}
                            </Badge>
                          </td>
                          <td>
                            <Badge tone={m.status === 'NEW' ? 'gold' : 'green'}>
                              {m.status === 'NEW' ? d.admin.msgNew : d.admin.msgRead}
                            </Badge>
                          </td>
                          <td className="text-end text-xs text-ink-700/60">{dateTimeStr(m.createdAt, locale)}</td>
                          <td className="text-end">
                            {m.status === 'NEW' ? (
                              <button className="btn-ghost btn-sm" disabled={busy} onClick={() => markRead(m)}>{d.admin.markRead}</button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

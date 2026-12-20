'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { num, dateTimeStr } from '@/lib/format';
import { Badge, EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type AdminData = {
  stats: { tenants: number; users: number; orders: number; tickets: number; invoices: number };
  tenants: { id: string; name: string; slug: string; plan: string; status: string; createdAt: string; usersCount: number; ordersCount: number }[];
  governance: { deploymentGate: string; production: string; payments: string };
};

export default function TenantsClient({ d, locale }: { d: Dict; locale: string }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await apiFetch<AdminData>('/api/v1/admin/tenants')); }
    catch (e) { setError(errCode(e) === 'FORBIDDEN:admin.platform' || errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function toggleTenant(t: { id: string; name: string }, action: 'suspend' | 'activate') {
    if (action === 'suspend' && !window.confirm(d.admin.suspendWarn)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/tenants/${t.id}`, { method: 'PATCH', body: JSON.stringify({ action }) });
      toast(d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{d.admin.tenants}</h1>
        <p className="page-sub">{d.admin.sub}</p>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={6} cols={5} /></div>
        : (
          <>
            <div className="flex flex-wrap gap-2">
              <span className="badge-red num">{data.governance.deploymentGate}</span>
              <span className="badge-red num">PRODUCTION={data.governance.production}</span>
              <span className="badge-amber num">PAYMENTS={data.governance.payments}</span>
            </div>
            <div className="card overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{d.settings.tenantName}</th><th>{d.settings.slug}</th><th>{d.settings.plan}</th>
                    <th className="text-end">{d.users.title}</th><th className="text-end">{d.admin.totalOrders}</th>
                    <th>{d.common.status}</th><th className="text-end">{d.common.date}</th><th className="text-end">{d.common.actions}</th>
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
                      <td><Badge tone={t.status === 'ACTIVE' ? 'green' : 'red'}>{t.status === 'ACTIVE' ? d.admin.active : d.admin.suspended}</Badge></td>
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
          </>
        )}
      {data && data.tenants.length === 0 ? <div className="card"><EmptyState title={d.states.empty} /></div> : null}
    </div>
  );
}

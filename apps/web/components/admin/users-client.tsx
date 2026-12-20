'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { num, dateTimeStr } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, Pagination, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type PlatformUser = {
  id: string; name: string; email: string; role: string; status: string; tenantId: string | null;
  createdAt: string; activeSessions: number;
};
type UsersResponse = { items: PlatformUser[]; page: number; pageSize: number; total: number };

export default function UsersClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [data, setData] = useState<UsersResponse | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('ALL');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'SITE_EDITOR' });

  const load = useCallback(async () => {
    setError(null);
    try { setData(await apiFetch<UsersResponse>(`/api/v1/admin/users?page=${page}&pageSize=15&q=${encodeURIComponent(q)}&role=${role}`)); }
    catch (e) { setError(errCode(e) === 'FORBIDDEN:admin.platform' || errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d, page, q, role]);

  useEffect(() => { load(); }, [load]);

  async function patch(id: string, action: string) {
    if (action === 'suspend' && !window.confirm(ac.confirmDelete)) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/users', { method: 'PATCH', body: JSON.stringify({ id, action }) });
      toast(d.common.saved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function create() {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/users', { method: 'POST', body: JSON.stringify(form) });
      toast(d.common.saved);
      setShowCreate(false);
      setForm({ name: '', email: '', password: '', role: 'SITE_EDITOR' });
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{ac.usersTitle}</h1>
          <p className="page-sub">{ac.rolesSub}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="input w-44" placeholder={d.common.search} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select className="select w-44" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
            <option value="ALL">{d.common.all}</option>
            <option value="PLATFORM_ADMIN">PLATFORM_ADMIN</option>
            <option value="SITE_EDITOR">SITE_EDITOR</option>
          </select>
          <button className="btn-primary" onClick={() => setShowCreate(true)}>+ {ac.newEditor}</button>
        </div>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={6} cols={5} /></div>
        : data.items.length === 0 ? <div className="card"><EmptyState title={d.states.empty} /></div>
        : (
          <div className="card overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{d.common.name}</th><th>{d.common.email}</th><th>Role</th><th>{d.common.status}</th>
                  <th className="text-end">{ac.sessionsActive}</th><th className="text-end">{d.common.date}</th><th className="text-end">{d.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.id}>
                    <td className="font-bold">{u.name}</td>
                    <td className="text-xs" dir="ltr">{u.email}</td>
                    <td><Badge tone={u.role === 'PLATFORM_ADMIN' ? 'gold' : 'blue'}>{u.role}</Badge></td>
                    <td><Badge tone={u.status === 'ACTIVE' ? 'green' : 'red'}>{u.status}</Badge></td>
                    <td className="num text-end">{num(u.activeSessions, locale)}</td>
                    <td className="text-end text-xs text-ink-700/60">{dateTimeStr(u.createdAt, locale)}</td>
                    <td className="text-end">
                      <div className="flex flex-wrap justify-end gap-1">
                        {u.status === 'ACTIVE'
                          ? <button className="btn-danger btn-sm" disabled={busy} onClick={() => patch(u.id, 'suspend')}>{d.admin.suspendTenant}</button>
                          : <button className="btn-primary btn-sm" disabled={busy} onClick={() => patch(u.id, 'activate')}>{d.admin.activateTenant}</button>}
                        <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(u.id, 'revoke_sessions')}>{ac.revokeSessions}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </div>
        )}

      <Dialog open={showCreate} title={ac.newEditor} onClose={() => setShowCreate(false)}>
        <div className="space-y-4">
          <Field label={d.common.name}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label={d.common.email}><input className="input" dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Password (min 10)">
            <input className="input" dir="ltr" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Role">
            <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="SITE_EDITOR">SITE_EDITOR — {d.ac.navContent}/{d.ac.navMedia}/SEO</option>
              <option value="PLATFORM_ADMIN">PLATFORM_ADMIN (Super Admin)</option>
            </select>
          </Field>
          <p className="tiny-note">{ac.secretNote}</p>
          <button className="btn-primary w-full" disabled={busy || form.name.length < 2 || !form.email.includes('@') || form.password.length < 10} onClick={create}>{d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

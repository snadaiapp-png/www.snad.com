'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { dateStr } from '@/lib/format';
import { Dialog, EmptyState, ErrorState, Field, StatusBadge, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type User = { id: string; name: string; email: string; role: string; status: string; phone: string | null; createdAt: string; activeSessions: number };

const ROLES = ['OWNER', 'MANAGER', 'SALES', 'SUPPORT'];
const emptyForm = { name: '', email: '', password: '', role: 'SALES', phone: '' };

export default function UsersPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'users.manage');
  const [items, setItems] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<{ items: User[] }>('/api/v1/users');
      setItems(res.items);
    } catch (e) {
      setError(errCode(e).startsWith('FORBIDDEN') ? d.errors['403'] : d.errors.network);
    }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function save() {
    if (form.name.trim().length < 2 || !form.email.includes('@') || form.password.length < 8) {
      toast(d.common.required, 'err');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/v1/users', { method: 'POST', body: JSON.stringify(form) });
      toast(d.common.saved);
      setCreateOpen(false);
      setForm({ ...emptyForm });
      await load();
    } catch (e) {
      const code = errCode(e);
      toast(code === 'EMAIL_TAKEN' ? d.users.emailTaken : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(u: User, action: 'suspend' | 'activate') {
    if (action === 'suspend' && !window.confirm(d.common.areYouSure)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ action }) });
      toast(d.users.suspendedDone);
      await load();
    } catch (e) {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.users.title}</h1>
          <p className="page-sub">{d.users.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={() => setCreateOpen(true)}>+ {d.users.addTitle}</button> : null}
      </div>

      <div className="card">
        {error ? <ErrorState message={error} onRetry={load} retryLabel={d.states.retry} />
         : !items ? <TableSkeleton rows={5} cols={5} />
         : items.length === 0 ? <EmptyState title={d.states.empty} />
         : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{d.common.name}</th>
                  <th>{d.common.email}</th>
                  <th>{d.users.role}</th>
                  <th>{d.common.status}</th>
                  <th className="text-end">{d.common.createdAt}</th>
                  {canManage ? <th className="text-end">{d.common.actions}</th> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((u) => (
                  <tr key={u.id}>
                    <td className="font-bold">{u.name}</td>
                    <td dir="ltr" className="text-xs">{u.email}</td>
                    <td><span className="chip">{(d.roles as unknown as Record<string, string>)[`role${u.role}`] ?? u.role}</span></td>
                    <td><StatusBadge status={u.status} d={d} /></td>
                    <td className="text-end text-xs text-ink-700/60">{dateStr(u.createdAt, locale)}</td>
                    {canManage ? (
                      <td className="text-end">
                        {u.id !== meta.user.id ? (
                          u.status === 'ACTIVE' ? (
                            <button className="btn-danger btn-sm" disabled={busy} onClick={() => setStatus(u, 'suspend')}>{d.users.suspend}</button>
                          ) : (
                            <button className="btn-primary btn-sm" disabled={busy} onClick={() => setStatus(u, 'activate')}>{d.users.activate}</button>
                          )
                        ) : <span className="tiny-note">—</span>}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={createOpen} title={d.users.addTitle} onClose={() => setCreateOpen(false)} wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={d.common.name}>
            <input className="input" value={form.name} onChange={set('name')} />
          </Field>
          <Field label={d.common.email}>
            <input className="input" dir="ltr" type="email" value={form.email} onChange={set('email')} />
          </Field>
          <Field label={d.users.defaultPwHint}>
            <input className="input" type="password" value={form.password} onChange={set('password')} />
          </Field>
          <Field label={d.users.role}>
            <select className="select" value={form.role} onChange={set('role')}>
              {ROLES.map((r) => <option key={r} value={r}>{(d.roles as unknown as Record<string, string>)[`role${r}`]}</option>)}
            </select>
          </Field>
          <Field label={d.common.phone}>
            <input className="input" dir="ltr" value={form.phone} onChange={set('phone')} />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setCreateOpen(false)}>{d.common.cancel}</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? d.common.loading : d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

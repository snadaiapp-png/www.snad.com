'use client';

import { useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta } from '@/lib/client/session';
import { invalidateSessionMeta } from '@/lib/client/session';
import { Field } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

export default function ProfilePage() {
  const { d } = useDict();
  const meta = useSessionMeta();
  const [name, setName] = useState(meta.user.name);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState(false);

  async function saveProfile() {
    if (name.trim().length < 2) { toast(d.common.required, 'err'); return; }
    setBusy(true);
    try {
      await apiFetch('/api/v1/auth/me', { method: 'PATCH', body: JSON.stringify({ name: name.trim() }) });
      invalidateSessionMeta();
      toast(d.profile.updated);
    } catch {
      toast(d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword() {
    if (currentPw.length < 1 || newPw.length < 8) { toast(d.auth.pwShort, 'err'); return; }
    setBusy(true);
    try {
      await apiFetch('/api/v1/auth/me', {
        method: 'PATCH', body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      toast(d.profile.pwChanged);
      setCurrentPw(''); setNewPw('');
    } catch (e) {
      toast(errCode(e) === 'WRONG_PASSWORD' ? d.profile.pwWrong : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <ToastHost />
      <div>
        <h1 className="page-title">{d.profile.title}</h1>
        <p className="page-sub">{d.profile.sub}</p>
      </div>

      <div className="grid max-w-3xl gap-4 lg:grid-cols-2">
        <section className="card-p space-y-4">
          <h2 className="font-extrabold text-ink-900">{d.profile.title}</h2>
          <Field label={d.common.name}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={d.common.email}>
            <input className="input" value={meta.user.email} disabled dir="ltr" />
          </Field>
          <Field label={d.users.role}>
            <input className="input" value={meta.user.role} disabled />
          </Field>
          <button className="btn-primary" onClick={saveProfile} disabled={busy}>{d.common.save}</button>
        </section>

        <section className="card-p space-y-4">
          <h2 className="font-extrabold text-ink-900">{d.profile.changePassword}</h2>
          <Field label={d.profile.currentPw}>
            <input className="input" type="password" autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
          </Field>
          <Field label={d.profile.newPw}>
            <input className="input" type="password" autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          </Field>
          <button className="btn-primary" onClick={changePassword} disabled={busy}>{d.profile.changePassword}</button>
        </section>
      </div>
    </div>
  );
}

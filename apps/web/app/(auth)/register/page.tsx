'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import { ToastHost, toast } from '@/components/ui/flash';

export default function RegisterPage() {
  const { d, locale } = useDict();
  const router = useRouter();
  const [form, setForm] = useState({ orgName: '', name: '', email: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState('');

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (form.orgName.trim().length < 2) e.orgName = d.auth.orgRequired;
    if (form.name.trim().length < 2) e.name = d.auth.nameRequired;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) e.email = d.auth.invalidEmail;
    if (form.password.length < 8) e.password = d.auth.pwShort;
    if (form.password !== form.confirm) e.confirm = d.auth.pwMismatch;
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setApiError('');
    if (!validate()) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({ orgName: form.orgName.trim(), name: form.name.trim(), email: form.email.trim(), password: form.password, locale }),
      });
      // Auto-login after successful registration
      await apiFetch('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: form.email.trim(), password: form.password }),
      });
      toast(d.common.saved);
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      const code = errCode(err);
      if (code === 'EMAIL_TAKEN') setErrors({ email: d.auth.emailTaken });
      else if (code === 'VALIDATION_ERROR') setApiError(d.common.savedFailed);
      else setApiError(d.errors[code === 'NETWORK' ? 'network' : '500']);
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-900 px-4 py-10" dir={locale === 'en' ? 'ltr' : 'rtl'}>
      <ToastHost />
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sanad-600 text-xl font-black text-white">س</span>
            <span className="text-lg font-black text-white">{d.common.appName}</span>
          </Link>
          <LocaleSwitcherClient locale={locale as 'ar' | 'en'} className="chip" />
        </div>
        <div className="card p-7">
          <h1 className="page-title">{d.auth.registerTitle}</h1>
          <p className="page-sub mb-6">{d.auth.registerSub}</p>
          <form onSubmit={submit} className="space-y-4" noValidate>
            {([
              ['orgName', d.auth.orgName, 'text'],
              ['name', d.auth.fullName, 'text'],
              ['email', d.common.email, 'email'],
              ['password', d.auth.password, 'password'],
              ['confirm', d.auth.confirmPassword, 'password'],
            ] as const).map(([key, label, type]) => (
              <div key={key}>
                <label className="label" htmlFor={key}>{label}</label>
                <input
                  id={key}
                  className="input"
                  type={type}
                  value={form[key]}
                  onChange={set(key)}
                  autoComplete={key === 'password' || key === 'confirm' ? 'new-password' : 'on'}
                  aria-invalid={Boolean(errors[key])}
                  required
                />
                {errors[key] ? <p className="field-error">{errors[key]}</p> : null}
              </div>
            ))}
            {apiError ? <p className="field-error" role="alert">{apiError}</p> : null}
            <button className="btn-primary w-full" disabled={busy} type="submit">
              {busy ? d.common.loading : d.auth.submitRegister}
            </button>
          </form>
          <p className="mt-5 text-center text-sm text-ink-700/70">
            {d.auth.haveAccount} <Link href="/login" className="link">{d.auth.goToLogin}</Link>
          </p>
        </div>
        <p className="tiny-note mt-4 text-center text-white/50">{d.landing.footerDemo}</p>
      </div>
    </div>
  );
}

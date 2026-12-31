'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';
import { ToastHost } from '@/components/ui/flash';

const DEMO_ACCOUNTS = [
  ['owner@snad.dev', 'Owner#1234'],
  ['manager@snad.dev', 'Manager#1234'],
  ['sales@snad.dev', 'Sales#1234'],
  ['support@snad.dev', 'Support#1234'],
  ['admin@snad.dev', 'Admin#1234'],
];

function LoginInner() {
  const { d, locale } = useDict();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') ?? '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // SECURITY: the demo-credentials helper exists ONLY on localhost development.
  // It must never render on any deployed host (hardening: demo creds out of the
  // real deployment path).
  const [showDemoHelper, setShowDemoHelper] = useState(false);
  useEffect(() => {
    setShowDemoHelper(/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(window.location.hostname));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.includes('@')) { setError(d.auth.invalidEmail); return; }
    if (password.length < 1) { setError(d.common.required); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ redirect: string }>('/api/v1/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password }),
      });
      router.push(next && next.startsWith('/') ? next : res.redirect);
      router.refresh();
    } catch (err) {
      const code = errCode(err);
      setError(code === 'INVALID_CREDENTIALS' ? d.auth.invalidCreds
        : code === 'ACCOUNT_SUSPENDED' ? d.auth.accountSuspended
        : code === 'TENANT_SUSPENDED' ? d.auth.accountSuspended
        : d.errors[code === 'NETWORK' ? 'network' : '500']);
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-900 px-4 py-10" dir={locale === 'en' ? 'ltr' : 'rtl'}>
      <ToastHost />
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandLogo height={40} priority />
            <span className="text-lg font-black text-white">{d.common.appName}</span>
          </Link>
          <LocaleSwitcherClient locale={locale as 'ar' | 'en'} className="chip" />
        </div>
        <div className="card p-7">
          <h1 className="page-title">{d.auth.loginTitle}</h1>
          <p className="page-sub mb-6">{d.auth.loginSub}</p>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div>
              <label className="label" htmlFor="email">{d.common.email}</label>
              <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="password">{d.auth.password}</label>
              <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            {error ? <p className="field-error" role="alert">{error}</p> : null}
            <button className="btn-primary w-full" disabled={busy} type="submit">
              {busy ? d.common.loading : d.auth.submitLogin}
            </button>
          </form>
          <p className="mt-5 text-center text-sm text-ink-700">
            {d.auth.noAccount} <Link href="/register" className="link">{d.auth.goToRegister}</Link>
          </p>
          {showDemoHelper ? (
          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-black uppercase tracking-wide text-amber-700">{d.auth.demoCreds}</p>
            <table className="mt-2 w-full text-xs text-ink-700">
              <thead>
                <tr>
                  <th scope="col" className="py-0.5 text-start">Email</th>
                  <th scope="col" className="py-0.5 text-end">Password</th>
                  <th scope="col" className="py-0.5 text-end"><span className="sr-only">{d.common.apply}</span></th>
                </tr>
              </thead>
              <tbody>
                {DEMO_ACCOUNTS.map(([em, pw]) => (
                  <tr key={em}>
                    <td className="py-0.5 font-bold">{em}</td>
                    <td className="num py-0.5 pe-2 text-end font-mono">{pw}</td>
                    <td className="py-0.5 text-end">
                      <button type="button" className="link min-h-6 px-2 py-0.5" onClick={() => { setEmail(em); setPassword(pw); }}>{d.common.apply}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          ) : null}
        </div>
        <p className="mt-4 text-center text-xs text-white/85">{d.landing.footerDemo}</p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}

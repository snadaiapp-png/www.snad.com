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
  const [mode, setMode] = useState<'login' | 'request' | 'confirm'>('login');
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState('');
  const [again, setAgain] = useState('');
  const t = (ar: string, en: string) => locale === 'ar' ? ar : en;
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

  function switchMode(target: typeof mode) {
    setMode(target); setPassword(''); setAgain(''); setCode(''); setError(''); setNotice('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.includes('@')) { setError(d.auth.invalidEmail); return; }
    if (mode !== 'login') {
      if (mode === 'confirm' && (!/^[0-9a-f]{48}$/.test(code.trim()) || password.trim().length < 12 || password.length > 100 || password !== again)) {
        setError(t('راجع الرمز وتطابق كلمتي المرور وطولهما من 12 إلى 100 حرف.', 'Check the code and use matching passwords of 12–100 characters.'));
        return;
      }
      setBusy(true);
      try {
        await apiFetch('/api/v1/auth/recovery', { method: 'POST', body: JSON.stringify(mode === 'request'
          ? { action: mode, email: email.trim() } : { action: mode, email: email.trim(), code: code.trim(), password }) });
        if (mode === 'request') {
          switchMode('confirm');
          setNotice(t('إذا كان الحساب مؤهلًا، سيصلك رمز صالح لمدة 15 دقيقة. تحقق من البريد غير المرغوب فيه.', 'If eligible, you will receive a code valid for 15 minutes. Check spam too.'));
        } else {
          switchMode('login');
          setNotice(t('تم تغيير كلمة المرور وإنهاء الجلسات السابقة. سجّل الدخول مجددًا.', 'Password changed and previous sessions ended. Sign in again.'));
        }
      } catch (err) {
        const reason = errCode(err);
        setError(reason === 'RATE_LIMITED' ? t('محاولات كثيرة. انتظر 15 دقيقة.', 'Too many attempts. Wait 15 minutes.')
          : reason === 'RECOVERY_UNAVAILABLE' ? t('الاستعادة غير متاحة حاليًا. تواصل مع الدعم.', 'Recovery unavailable. Contact support.')
          : reason === 'INVALID_OR_EXPIRED' ? t('الرمز غير صحيح أو انتهت صلاحيته.', 'Invalid or expired code.')
          : t('تحقق من البريد والاتصال وحاول مجددًا.', 'Check your email and connection and retry.'));
      } finally { setBusy(false); }
      return;
    }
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
          <h1 className="page-title">{mode === 'login' ? d.auth.loginTitle : t('استعادة كلمة المرور', 'Reset password')}</h1>
          <p className="page-sub mb-6"><span role="status">{notice || (mode === 'login' ? d.auth.loginSub : t('أدخل بريد الحساب المسجل.', 'Enter your registered email.'))}</span></p>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div>
              <label className="label" htmlFor="email">{d.common.email}</label>
              <input id="email" readOnly={mode === 'confirm'} className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            {mode === 'confirm' && <>
              <label className="label" htmlFor="reset-code">{t('رمز الاستعادة', 'Recovery code')}</label>
              <input id="reset-code" className="input" dir="ltr" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} />
              <label className="label" htmlFor="new-pass">{t('كلمة مرور جديدة (12–100 حرف)', 'New password (12–100 characters)')}</label>
              <input id="new-pass" className="input" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
              <label className="label" htmlFor="repeat-pass">{t('تأكيد كلمة المرور', 'Confirm password')}</label>
              <input id="repeat-pass" className="input" type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} />
            </>}
            {mode === 'login' && <div>
              <label className="label" htmlFor="password">{d.auth.password}</label>
              <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>}
            {error ? <p className="field-error" role="alert">{error}</p> : null}
            <button className="btn-primary w-full" disabled={busy} type="submit">
              {busy ? d.common.loading : mode === 'request' ? t('إرسال رمز الاستعادة', 'Send recovery code') : mode === 'confirm' ? t('تغيير كلمة المرور', 'Change password') : d.auth.submitLogin}
            </button>
          </form>
          <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm">
            {mode !== 'request' && <button type="button" className="link" disabled={busy} onClick={() => switchMode('request')}>{mode === 'login' ? t('نسيت كلمة المرور؟', 'Forgot password?') : t('طلب رمز آخر', 'Request another code')}</button>}
            {mode !== 'login' && <><button type="button" className="link" disabled={busy} onClick={() => switchMode('login')}>{t('العودة للدخول', 'Back to login')}</button><Link className="link" href="/contact">{t('الدعم', 'Support')}</Link></>}
          </div>
          <p className="mt-5 text-center text-sm text-ink-700">
            {d.auth.noAccount} <Link href="/register" className="link">{d.auth.goToRegister}</Link>
          </p>
          {showDemoHelper && mode === 'login' ? (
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

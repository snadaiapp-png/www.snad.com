'use client';

import { useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';

type Sent = { id: string; delivery: 'SENT' | 'PENDING' | 'FAILED' };

/**
 * Public contact form on the landing page. Every submission is stored in the
 * platform message inbox (real DB record) and delivered to the support email
 * snad.ai.app@gmail.com — immediately via SMTP when configured, otherwise the
 * message stays PENDING in the inbox (never a fake success).
 */
export default function ContactForm({ rtl }: { rtl: boolean }) {
  const { d } = useDict();
  const [form, setForm] = useState({ name: '', email: '', phone: '', subject: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Sent | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (form.name.trim().length < 2 || !form.email.includes('@') || form.subject.trim().length < 2) {
      setError(d.common.required);
      return;
    }
    if (form.message.trim().length < 10) {
      setError(d.landing.contactShortMsg);
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<Sent>('/api/v1/messages', {
        method: 'POST',
        body: JSON.stringify({ ...form, phone: form.phone || undefined }),
      });
      setDone(res);
      setForm({ name: '', email: '', phone: '', subject: '', message: '' });
    } catch (err) {
      const code = errCode(err);
      setError(code === 'VALIDATION_ERROR' ? d.common.required : code === 'RATE_LIMITED' ? d.errors['500'] : d.errors.network);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4" noValidate aria-label={d.landing.contactTitle}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="c-name">{d.common.name} *</label>
          <input id="c-name" className="input" value={form.name} onChange={set('name')} maxLength={80} required />
        </div>
        <div>
          <label className="label" htmlFor="c-email">{d.common.email} *</label>
          <input id="c-email" className="input" type="email" autoComplete="email" value={form.email} onChange={set('email')} maxLength={120} required />
        </div>
        <div>
          <label className="label" htmlFor="c-phone">{d.landing.contactPhoneLabel}</label>
          <input id="c-phone" className="input" type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} maxLength={24} dir="ltr" />
        </div>
        <div>
          <label className="label" htmlFor="c-subject">{d.landing.contactSubject} *</label>
          <input id="c-subject" className="input" value={form.subject} onChange={set('subject')} maxLength={120} required />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="c-message">{d.landing.contactMessage} *</label>
        <textarea id="c-message" className="input min-h-28" rows={4} value={form.message} onChange={set('message')} maxLength={2000} required />
      </div>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      {done ? (
        <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-bold text-green-800" role="status">
          {done.delivery === 'SENT' ? d.landing.contactSent : d.landing.contactSentPending}
        </p>
      ) : null}
      <button className="btn-primary w-full sm:w-auto" disabled={busy} type="submit">
        {busy ? d.landing.contactSending : d.landing.contactSend}
      </button>
      {rtl ? null : <span className="sr-only">Contact form</span>}
    </form>
  );
}

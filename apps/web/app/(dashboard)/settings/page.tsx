'use client';

import { useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { ErrorState, Field, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Settings = {
  name: string; slug: string; plan: string; status: string; currency: string;
  taxRate: number; locale: string; storefrontEnabled: boolean; storeNameAr: string; storeNameEn: string;
};

export default function SettingsPage() {
  const { d } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'settings.manage');
  const [form, setForm] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<Settings>('/api/v1/settings')
      .then(setForm)
      .catch(() => setError(d.errors.network));
  }, [d]);

  if (error) return <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>;
  if (!form) return <div className="card"><TableSkeleton rows={8} cols={3} /></div>;

  async function save() {
    if (!form) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name, taxRate: form.taxRate, currency: form.currency, locale: form.locale,
          storefrontEnabled: form.storefrontEnabled, storeNameAr: form.storeNameAr, storeNameEn: form.storeNameEn,
        }),
      });
      toast(d.settings.saved);
    } catch (e) {
      toast(errCode(e) === 'VALIDATION_ERROR' ? d.common.savedFailed : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof Settings, type?: 'bool' | 'num') =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      if (!form) return;
      const v = type === 'bool' && e.target instanceof HTMLInputElement ? e.target.checked : type === 'num' ? Number(e.target.value) : e.target.value;
      setForm({ ...form, [k]: v } as Settings);
    };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.settings.title}</h1>
        <p className="page-sub">{d.settings.sub}</p>
      </div>

      <div className="card-p max-w-3xl space-y-5">
        <h2 className="font-extrabold text-ink-900">{d.settings.orgInfo}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={d.settings.tenantName}>
            <input className="input" value={form.name} onChange={set('name')} disabled={!canManage} />
          </Field>
          <Field label={d.settings.slug}>
            <input className="input" value={form.slug} disabled dir="ltr" />
          </Field>
          <Field label={d.settings.plan}>
            <input className="input" value={form.plan} disabled />
          </Field>
          <Field label={d.settings.currency}>
            <select className="select" value={form.currency} onChange={set('currency')} disabled={!canManage}>
              {['SAR', 'USD', 'AED'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label={d.settings.taxRate}>
            <input className="input num" type="number" min="0" max="50" step="0.01" value={Math.round(form.taxRate * 10000) / 100} onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) / 100 })} disabled={!canManage} />
          </Field>
          <Field label={d.settings.defaultLocale}>
            <select className="select" value={form.locale} onChange={set('locale')} disabled={!canManage}>
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </select>
          </Field>
        </div>
        <p className="tiny-note">{d.settings.taxHint}</p>

        <h2 className="pt-2 font-extrabold text-ink-900">{d.settings.storefront}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm font-bold text-ink-700">
            <input type="checkbox" checked={form.storefrontEnabled} onChange={set('storefrontEnabled', 'bool')} disabled={!canManage} />
            {d.settings.storeEnabled}
          </label>
          <Field label={d.settings.storeNameAr}>
            <input className="input" dir="rtl" value={form.storeNameAr} onChange={set('storeNameAr')} disabled={!canManage} />
          </Field>
          <Field label={d.settings.storeNameEn}>
            <input className="input" dir="ltr" value={form.storeNameEn} onChange={set('storeNameEn')} disabled={!canManage} />
          </Field>
        </div>

        {canManage ? (
          <div className="flex justify-end">
            <button className="btn-primary" onClick={save} disabled={busy}>{busy ? d.common.loading : d.common.save}</button>
          </div>
        ) : <p className="field-error">{d.errors['403']}</p>}
      </div>
    </div>
  );
}

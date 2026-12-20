'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { num } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Totals = { afterDiscount: number; tax: number; total: number };
type Plan = {
  id: string; key: string; nameAr: string; nameEn: string; basePrice: number; discountPct: number;
  currency: string; period: string; taxRate: number; trialDays: number;
  featuresAr: string; featuresEn: string; badgeAr: string | null; badgeEn: string | null;
  featured: boolean; visible: boolean; status: string; position: number;
  totals?: Totals;
};
type PricingResponse = { items: Plan[]; publicView: { plans: { key: string; finalPrice: number }[] }; source: 'DB' | 'FALLBACK' };

function parseFeatures(s: string): string[] {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; }
}

const emptyForm = {
  key: '', nameAr: '', nameEn: '', basePrice: 799, discountPct: 0, currency: 'SAR',
  period: 'MONTHLY', taxRate: 0.15, trialDays: 14,
  featuresAr: '', featuresEn: '', featured: false, visible: true, status: 'DRAFT',
};

export default function PricingClient({ d, locale }: { d: Dict; locale: string }) {
  const ac = d.ac;
  const [data, setData] = useState<PricingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await apiFetch<PricingResponse>('/api/v1/admin/pricing')); }
    catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function patch(id: string, data_: Record<string, unknown>) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/admin/pricing/${id}`, { method: 'PATCH', body: JSON.stringify(data_) });
      toast(ac.planSaved);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  async function create() {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/pricing', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          basePrice: Number(form.basePrice), discountPct: Number(form.discountPct),
          taxRate: Number(form.taxRate), trialDays: Number(form.trialDays),
          featuresAr: form.featuresAr.split('\n').map((s) => s.trim()).filter(Boolean),
          featuresEn: form.featuresEn.split('\n').map((s) => s.trim()).filter(Boolean),
        }),
      });
      toast(ac.planSaved);
      setShowCreate(false);
      setForm(emptyForm);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{ac.plans}</h1>
          <p className="page-sub">{ac.priceNote}</p>
        </div>
        <button className="btn-primary" onClick={() => setShowCreate(true)}>+ {ac.newPlan}</button>
      </div>

      {data ? (
        <div className="card flex flex-wrap items-center gap-3 px-5 py-3">
          <span className="text-xs font-bold text-ink-700">{ac.plansSource}:</span>
          <Badge tone={data.source === 'DB' ? 'green' : 'amber'}>{data.source === 'DB' ? ac.sourceDb : ac.sourceFallback}</Badge>
          <span className="num tiny-note">{data.publicView.plans.map((p) => `${p.key}=${num(p.finalPrice, locale)}`).join(' · ')}</span>
        </div>
      ) : null}

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : !data ? <div className="card"><TableSkeleton rows={5} cols={6} /></div>
        : data.items.length === 0 ? <div className="card"><EmptyState title={d.states.empty} hint={ac.newPlan} /></div>
        : (
          <div className="grid gap-4 lg:grid-cols-3">
            {data.items.map((p) => (
              <div key={p.id} className={`card p-5 ${p.featured ? 'ring-2 ring-gold-400' : ''}`}>
                <div className="ac-toolbar">
                  <div>
                    <h3 className="font-extrabold text-ink-900">{p.nameAr}</h3>
                    <p className="num text-xs text-ink-700/50" dir="ltr">{p.key}</p>
                  </div>
                  <div className="flex gap-1">
                    <Badge tone={p.status === 'PUBLISHED' ? 'green' : p.status === 'DRAFT' ? 'amber' : 'gray'}>{p.status}</Badge>
                    {p.featured ? <Badge tone="gold">★ {ac.featuredPlan}</Badge> : null}
                    {!p.visible ? <Badge tone="red">{ac.hide}</Badge> : null}
                  </div>
                </div>
                <p className="mt-3">
                  <span className="num text-3xl font-black text-ink-900">{num(p.basePrice, locale)}</span>
                  <span className="text-sm text-ink-700/60"> {p.currency} / {p.period === 'MONTHLY' ? ac.monthly : ac.annual}</span>
                </p>
                {p.totals ? (
                  <p className="num tiny-note mt-1">{ac.finalPrice}: {num(p.totals.afterDiscount, locale)} · {ac.vat}: {num(p.totals.tax, locale)} · {ac.totalWithVat}: <strong>{num(p.totals.total, locale)}</strong></p>
                ) : null}
                <ul className="mt-3 space-y-1.5 text-sm text-ink-700">
                  {parseFeatures(p.featuresAr).map((f) => <li key={f}>· {f}</li>)}
                </ul>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(p.id, { status: p.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED' })}>
                    {p.status === 'PUBLISHED' ? ac.unpublish : ac.publish}
                  </button>
                  <button className="btn-ghost btn-sm" disabled={busy || p.featured} onClick={() => patch(p.id, { featured: true })}>{ac.featuredPlan}</button>
                  <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(p.id, { visible: !p.visible })}>{p.visible ? ac.hide : ac.show}</button>
                  <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(p.id, { move: 'up' })}>↑</button>
                  <button className="btn-ghost btn-sm" disabled={busy} onClick={() => patch(p.id, { move: 'down' })}>↓</button>
                  <button className="btn-danger btn-sm" disabled={busy} onClick={async () => {
                    if (!window.confirm(ac.confirmDelete)) return;
                    try { await apiFetch(`/api/v1/admin/pricing/${p.id}`, { method: 'DELETE' }); toast(d.common.deleted); await load(); }
                    catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
                  }}>{d.common.delete}</button>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-ink-100 pt-4">
                  <Field label={ac.basePrice}>
                    <input type="number" className="input" defaultValue={p.basePrice} min={0} step="1"
                      onBlur={(e) => { const v = Number(e.target.value); if (v !== p.basePrice) patch(p.id, { basePrice: v }); }} />
                  </Field>
                  <Field label={ac.discount}>
                    <input type="number" className="input" defaultValue={p.discountPct} min={0} max={100}
                      onBlur={(e) => { const v = Number(e.target.value); if (v !== p.discountPct) patch(p.id, { discountPct: v }); }} />
                  </Field>
                  <Field label={`${ac.titleAr}`}>
                    <input className="input" defaultValue={p.nameAr}
                      onBlur={(e) => { if (e.target.value !== p.nameAr) patch(p.id, { nameAr: e.target.value }); }} />
                  </Field>
                  <Field label={`${ac.titleEn}`}>
                    <input className="input" defaultValue={p.nameEn}
                      onBlur={(e) => { if (e.target.value !== p.nameEn) patch(p.id, { nameEn: e.target.value }); }} />
                  </Field>
                  <div className="col-span-2">
                    <Field label={`${ac.features} (AR) — ${ac.featureHint}`}>
                      <textarea className="textarea" defaultValue={parseFeatures(p.featuresAr).join('\n')}
                        onBlur={(e) => patch(p.id, { featuresAr: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })} />
                    </Field>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

      <Dialog open={showCreate} title={ac.newPlan} onClose={() => setShowCreate(false)}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={ac.planKey}><input className="input" dir="ltr" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} /></Field>
          <Field label={ac.basePrice}><input type="number" className="input" value={form.basePrice} onChange={(e) => setForm({ ...form, basePrice: Number(e.target.value) })} /></Field>
          <Field label={ac.titleAr}><input className="input" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} /></Field>
          <Field label={ac.titleEn}><input className="input" value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} /></Field>
          <Field label={ac.features + ' (AR)'}><textarea className="textarea" value={form.featuresAr} onChange={(e) => setForm({ ...form, featuresAr: e.target.value })} /></Field>
          <Field label={ac.features + ' (EN)'}><textarea className="textarea" value={form.featuresEn} onChange={(e) => setForm({ ...form, featuresEn: e.target.value })} /></Field>
          <Field label={ac.currency}>
            <select className="select" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
              <option value="SAR">SAR</option><option value="USD">USD</option><option value="AED">AED</option>
            </select>
          </Field>
          <Field label={ac.period}>
            <select className="select" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })}>
              <option value="MONTHLY">{ac.monthly}</option><option value="ANNUAL">{ac.annual}</option>
            </select>
          </Field>
        </div>
        <button className="btn-primary mt-4 w-full" disabled={busy || !form.key || form.nameAr.length < 2 || form.nameEn.length < 2} onClick={create}>{d.common.save}</button>
      </Dialog>
    </div>
  );
}

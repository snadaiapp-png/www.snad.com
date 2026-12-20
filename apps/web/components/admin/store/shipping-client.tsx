'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Method = { id: string; zoneId?: string; nameAr: string; nameEn: string; type?: string; cost?: number; etaMinDays?: number; etaMaxDays?: number; active?: boolean; countries?: string; position?: number; costPerKg?: number | null; freeOver?: number | null; minOrderValue?: number | null };
type Zone = { id: string; nameAr: string; nameEn: string; countries: string; active: boolean; position: number; methods: Method[] };

export default function ShippingClient({ rtl }: { rtl: boolean }) {
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [provider, setProvider] = useState<{ providerStatus: string; providerBlocker: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [newMethod, setNewMethod] = useState<Record<string, string | number>>({ zoneId: '', nameAr: '', nameEn: '', type: 'FIXED', cost: 0, etaMinDays: 2, etaMaxDays: 5 });

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ zones: Zone[]; providerStatus: string; providerBlocker: string }>('/api/v1/admin/store/shipping');
      setZones(res.zones);
      setProvider({ providerStatus: res.providerStatus, providerBlocker: res.providerBlocker });
      setNewMethod((n) => ({ ...n, zoneId: n.zoneId || res.zones[0]?.id || '' }));
    } catch (e) { toast(errCode(e), 'err'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function addMethod() {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/shipping', { method: 'POST', body: JSON.stringify({ kind: 'method', ...newMethod }) });
      toast(rtl ? 'أضيفت الطريقة' : 'Method added');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }
  async function toggleMethod(m: Method) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/shipping', { method: 'PATCH', body: JSON.stringify({ kind: 'method', id: m.id, active: !m.active }) });
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }
  async function updateEta(m: Method, etaMinDays: number, etaMaxDays: number) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/shipping', { method: 'PATCH', body: JSON.stringify({ kind: 'method', id: m.id, etaMinDays, etaMaxDays }) });
      toast(rtl ? 'حُدثت النافذة التقديرية (سجل التدقيق)' : 'Estimate updated (audited)');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);

  return (
    <div>
      <ToastHost />
      <h1 className="text-xl font-black text-ink-900">{t('الشحن', 'Shipping')}</h1>
      <p className="tiny-note mt-0.5">{t('مناطق + طرق: ثابت / مجاني فوق مبلغ / بالوزن / حسب قيمة الطلب. الأسعار المحسوبة من مزود خارجي غير متصلة.', 'Zones + methods: fixed / free-over / weight / order-value. Provider-calculated rates are NOT CONNECTED.')}</p>
      {provider && (
        <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
          {t('تكامل مزود الشحن', 'Shipping provider API')}: {provider.providerStatus} — {provider.providerBlocker}
        </p>
      )}
      {!zones ? <div className="card mt-4"><TableSkeleton rows={4} cols={5} /></div> : (
        <div className="mt-4 space-y-3">
          {zones.map((z) => (
            <div key={z.id} className="card p-4">
              <p className="text-sm font-black">{z.nameAr} <span className="tiny-note" dir="ltr">{z.countries}</span> {!z.active && <Badge tone="red">{t('موقوفة', 'Inactive')}</Badge>}</p>
              <table className="table mt-2">
                <thead><tr><th>{t('الطريقة', 'Method')}</th><th>{t('النوع', 'Type')}</th><th>{t('التكلفة', 'Cost')}</th><th>{t('النافذة التقديرية', 'ETA window')}</th><th>{t('إجراءات', 'Actions')}</th></tr></thead>
                <tbody>
                  {z.methods.map((m) => (
                    <tr key={m.id}>
                      <td className="font-bold">{m.nameAr}<span className="block tiny-note">{m.nameEn}</span></td>
                      <td>{m.type}{m.type === 'WEIGHT' && m.costPerKg != null ? ` (+${m.costPerKg}/kg)` : ''}{m.type === 'FREE' && m.freeOver != null ? ` ≥${m.freeOver}` : ''}</td>
                      <td className="num">{m.cost === 0 ? t('مجاني', 'Free') : m.cost}</td>
                      <td>
                        <span className="flex items-center gap-1">
                          <input type="number" className="input w-14" defaultValue={m.etaMinDays} min={0} aria-label="min days" onBlur={(e) => updateEta(m, Number(e.target.value), m.etaMaxDays ?? 7)} />
                          <span>–</span>
                          <input type="number" className="input w-14" defaultValue={m.etaMaxDays} min={0} aria-label="max days" onBlur={(e) => updateEta(m, m.etaMinDays ?? 2, Number(e.target.value))} />
                          <span className="tiny-note">{t('أيام', 'd')}</span>
                        </span>
                      </td>
                      <td><button className="btn-ghost btn-sm" disabled={busy} onClick={() => toggleMethod(m)}>{m.active ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <div className="card p-4">
            <p className="text-sm font-black">{t('إضافة طريقة شحن', 'Add shipping method')}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-4">
              <select className="select" value={String(newMethod.zoneId)} onChange={(e) => setNewMethod({ ...newMethod, zoneId: e.target.value })} aria-label="zone">
                {zones.map((z) => <option key={z.id} value={z.id}>{z.nameAr}</option>)}
              </select>
              <input className="input" placeholder={t('الاسم (عربي)', 'Name AR')} value={String(newMethod.nameAr)} onChange={(e) => setNewMethod({ ...newMethod, nameAr: e.target.value })} />
              <input className="input" placeholder="Name EN" value={String(newMethod.nameEn)} onChange={(e) => setNewMethod({ ...newMethod, nameEn: e.target.value })} />
              <select className="select" value={String(newMethod.type)} onChange={(e) => setNewMethod({ ...newMethod, type: e.target.value })} aria-label="type">
                <option value="FIXED">FIXED</option><option value="FREE">FREE</option><option value="WEIGHT">WEIGHT</option><option value="ORDER_VALUE">ORDER_VALUE</option>
              </select>
              <input type="number" className="input" placeholder={t('التكلفة', 'Cost')} value={Number(newMethod.cost)} onChange={(e) => setNewMethod({ ...newMethod, cost: Number(e.target.value) })} />
              <input type="number" className="input" placeholder={t('أدنى أيام', 'Min days')} value={Number(newMethod.etaMinDays)} onChange={(e) => setNewMethod({ ...newMethod, etaMinDays: Number(e.target.value) })} />
              <input type="number" className="input" placeholder={t('أقصى أيام', 'Max days')} value={Number(newMethod.etaMaxDays)} onChange={(e) => setNewMethod({ ...newMethod, etaMaxDays: Number(e.target.value) })} />
              <button className="btn-primary btn-sm" onClick={addMethod} disabled={busy || !newMethod.nameAr}>{t('إضافة', 'Add')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { dateTimeStr } from '@/lib/format';
import { Badge, Dialog, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';
import MediaPicker, { type MediaAsset } from '@/components/admin/media-picker';

type GroupDef = { key: string; type: 'text' | 'media'; labelAr: string; labelEn: string };
type SettingsResponse = { groups: Record<string, GroupDef[]>; values: Record<string, string>; emailProvider: string };
type VersionRow = { id: string; versionNo: number; note: string | null; actorName: string | null; createdAt: string; snapshot: string };

export default function SettingsClient({ d, locale, group }: { d: Dict; locale: string; group: 'branding' | 'contact' | 'seo' }) {
  const ac = d.ac;
  const rtl = locale === 'ar';
  const [defs, setDefs] = useState<GroupDef[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerKey, setPickerKey] = useState<string | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const [versions, setVersions] = useState<VersionRow[]>([]);

  const title = group === 'branding' ? ac.brandingTitle : group === 'contact' ? (rtl ? 'بيانات المنشأة والسياسات' : 'Business details and policies') : ac.seoTitle;
  const sub = group === 'branding' ? ac.brandingSub : group === 'contact' ? (rtl ? 'بيانات التواصل عامة. مسودات السياسات ومدد الحفظ للتوثيق فقط ولا تشغّل الحذف التلقائي.' : 'Contact details are public. Drafts and retention periods are internal and do not schedule deletion.') : ac.seoGlobal;

  const load = useCallback(async () => {
    setError(null); setLoading(true);
    try {
      const res = await apiFetch<SettingsResponse>('/api/v1/admin/settings');
      setDefs(res.groups[group] ?? []);
      setValues(Object.fromEntries((res.groups[group] ?? []).map((g) => [g.key, res.values[g.key] ?? ''])));
    } catch (e) { setError(errCode(e) === 'UNAUTHENTICATED' ? d.errors['403'] : d.errors.network); }
    finally { setLoading(false); }
  }, [d, group]);

  useEffect(() => { load(); }, [load]);

  async function save() {
    if (group === 'contact') {
      const vat = values['contact.vatNumber'];
      const status = values['contact.taxStatus'];
      if ((status === 'registered' && !vat) || (status === 'unregistered' && vat)) {
        toast(rtl ? 'راجع حالة التسجيل والرقم الضريبي.' : 'Check registration and VAT number.', 'err');
        return;
      }
    }
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/settings', { method: 'PUT', body: JSON.stringify({ group, values }) });
      toast(d.common.saved);
    } catch (e) {
      const code = errCode(e);
      toast(code.startsWith('FORBIDDEN') ? ac.denied : `${d.common.savedFailed}: ${code}`, 'err');
    } finally { setBusy(false); }
  }

  async function openVersions() {
    try {
      const res = await apiFetch<{ versions: VersionRow[] }>(`/api/v1/admin/settings/versions?entity=SiteSetting&entityId=${group}`);
      setVersions(res.versions);
      setShowVersions(true);
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
  }

  async function restore(versionNo: number) {
    if (!window.confirm(ac.restoreConfirm)) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/settings/versions', {
        method: 'POST', body: JSON.stringify({ entity: 'SiteSetting', entityId: group, versionNo }),
      });
      toast(d.common.saved);
      setShowVersions(false);
      await load();
    } catch (e) { toast(`${d.common.savedFailed}: ${errCode(e)}`, 'err'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="ac-toolbar">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-sub">{sub}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={openVersions}>{ac.versions}</button>
          <button type="submit" form="site-settings" className="btn-primary" disabled={busy || loading || !!error}>{d.common.save}</button>
        </div>
      </div>

      {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
        : loading ? <div className="card"><TableSkeleton rows={6} cols={3} /></div>
        : (
          <div className="card">
            <form id="site-settings" onSubmit={e => { e.preventDefault(); void save(); }} className="grid gap-5 px-5 py-5 md:grid-cols-2">
              {defs.map((def) => (
                <div key={def.key}>
                  <label htmlFor={def.key} className="label">{rtl ? def.labelAr : def.labelEn}</label>
                  {def.type === 'media' ? (
                    <div className="flex items-center gap-3">
                      {values[def.key] ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/v1/media/${values[def.key]}/raw`} alt="" className="h-12 w-20 rounded-lg border border-ink-100 object-cover" />
                          <button className="btn-ghost btn-sm" onClick={() => setValues({ ...values, [def.key]: '' })}>{ac.removeSelection}</button>
                        </>
                      ) : (
                        <button className="btn-ghost btn-sm" onClick={() => setPickerKey(def.key)}>{ac.selectImage}</button>
                      )}
                    </div>
                  ) : def.key.endsWith('Draft') ? (
                    <textarea id={def.key} className="input min-h-32" rows={5} maxLength={5000} value={values[def.key] ?? ''}
                      onChange={e => setValues({ ...values, [def.key]: e.target.value })} />
                  ) : def.key === 'contact.taxStatus' ? (
                    <select id={def.key} className="input" value={values[def.key] ?? ''} onChange={e => setValues({ ...values, [def.key]: e.target.value })}>
                      <option value="">{rtl ? 'لم يحدد بعد' : 'Unconfirmed'}</option>
                      <option value="registered">{rtl ? 'مسجل' : 'Registered'}</option>
                      <option value="unregistered">{rtl ? 'غير مسجل' : 'Not registered'}</option>
                    </select>
                  ) : (
                    <input id={def.key}
                      pattern={def.key.endsWith('Days') ? '[1-9][0-9]{0,4}' : def.key === 'contact.registration' ? '[0-9]{10}' : def.key === 'contact.vatNumber' ? '3[0-9]{13}3' : def.key === 'contact.whatsapp' ? '[+]?[1-9][0-9]{7,14}' : undefined}
                      maxLength={5000}
                      className="input"
                      value={values[def.key] ?? ''}
                      onChange={(e) => setValues({ ...values, [def.key]: e.target.value })}
                      dir={def.key.includes('email') || def.key.includes('Url') || def.key.includes('url') || def.key.includes('phone') || def.key.includes('whatsapp') ? 'ltr' : undefined}
                      type={def.key.toLowerCase().endsWith('email') ? 'email' : def.key.includes('mapUrl') || def.key.includes('Url') ? 'url' : 'text'}
                    />
                  )}
                  {def.key === 'contact.email' ? <p className="tiny-note mt-1">{ac.contactEmailNote}</p> : null}
                </div>
              ))}
            </form>
            {group === 'branding' ? <p className="tiny-note border-t border-ink-100 px-5 py-3">{ac.faviconNote}</p> : null}
          </div>
        )}

      <MediaPicker
        open={pickerKey !== null}
        onClose={() => setPickerKey(null)}
        d={d}
        onSelect={(asset: MediaAsset | null) => { if (asset && pickerKey) setValues((v) => ({ ...v, [pickerKey]: asset.id })); }}
      />

      <Dialog open={showVersions} title={ac.versions} onClose={() => setShowVersions(false)}>
        {versions.length === 0 ? <p className="tiny-note">{d.states.empty}</p> : (
          <table className="tbl">
            <thead><tr><th>{ac.version}</th><th>{ac.versionBy}</th><th className="text-end">{ac.auditTime}</th><th /></tr></thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id}>
                  <td className="num font-bold">#{v.versionNo} <span className="tiny-note">{v.note}</span></td>
                  <td className="text-xs">{v.actorName ?? '—'}</td>
                  <td className="text-end text-xs text-ink-700/60">{dateTimeStr(v.createdAt, locale)}</td>
                  <td className="text-end">
                    <button className="btn-ghost btn-sm" onClick={() => restore(v.versionNo)}>{ac.restore}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Dialog>

      <p className="tiny-note flex items-center gap-2">
        <Badge tone="gray">versions: append-only</Badge>
        {ac.restoreConfirm}
      </p>
    </div>
  );
}

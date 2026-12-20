'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { EmptyState, TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import { resolveConfig } from './module-configs';

export type FieldDef = {
  key: string;
  labelAr: string;
  type: 'text' | 'textarea' | 'number' | 'select' | 'checkbox' | 'date' | 'json';
  options?: { value: string; labelAr: string }[];
  required?: boolean;
  half?: boolean;
  readOnly?: boolean;
  placeholder?: string;
};

export type CrudModuleConfig = {
  endpoint: string;
  titleAr: string; titleEn: string;
  descAr?: string; descEn?: string;
  columns: { key: string; labelAr: string; type?: 'text' | 'number' | 'bool' | 'date' | 'badge' }[];
  fields: FieldDef[];
  createPermission: string;
  writePermission: string;
  idKey?: string;
  extraQuery?: string;
  /** Query param name for delete (default 'id'); e.g. currencies use 'code'. */
  deleteIdParam?: string;
  transformIn?: (row: Record<string, unknown>) => Record<string, unknown>;
  transformOut?: (data: Record<string, unknown>) => Record<string, unknown>;
  disableCreate?: boolean;
  disableDelete?: boolean;
};

type Row = Record<string, unknown>;

const f2 = (v: unknown) => typeof v === 'number' ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v) : String(v ?? '');
const fmtDate = (v: unknown) => v && typeof v === 'string' ? new Date(v).toLocaleDateString('ar-SA-u-nu-latn') : String(v ?? '');

function cell(row: Row, c: { key: string; type?: string }): string {
  const parts = c.key.split('.');
  let v: unknown = row;
  for (const p of parts) v = (v as Row)?.[p];
  if (v == null || v === '') return '—';
  if (c.type === 'bool') return v ? '✓' : '✗';
  if (c.type === 'number') return f2(v);
  if (c.type === 'date') return fmtDate(v);
  if (typeof v === 'boolean') return v ? '✓' : '✗';
  const s = String(v);
  return s.length > 60 ? `${s.slice(0, 60)}…` : s;
}

/** Generic Admin Store CRUD module — config resolved CLIENT-SIDE by key (serializable props only). */
export default function CrudModule({ configKey, rtl }: { configKey: string; rtl: boolean }) {
  const config = resolveConfig(configKey);
  if (!config) return <p className="card p-4 text-sm font-bold text-red-600">UNKNOWN_CONFIG:{configKey}</p>;
  return <CrudModuleInner config={config} rtl={rtl} />;
}

function CrudModuleInner({ config, rtl }: { config: CrudModuleConfig; rtl: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (q) params.set('q', q);
      if (config.extraQuery) params.set('where', config.extraQuery);
      const res = await apiFetch<{ items: Row[]; total: number }>(`${config.endpoint}?${params}`);
      setRows(res.items); setTotal(res.total);
    } catch (e) { toast(errCode(e), 'err'); setRows([]); }
  }, [config.endpoint, config.extraQuery, q, page]);

  useEffect(() => { load(); }, [load]);

  function openCreate() {
    const init: Record<string, unknown> = {};
    for (const fld of config.fields) init[fld.key] = fld.type === 'checkbox' ? false : fld.type === 'number' ? 0 : fld.type === 'select' ? fld.options?.[0]?.value ?? '' : '';
    setForm(init); setCreating(true); setEditing(null);
  }
  function openEdit(row: Row) {
    const id = row[config.idKey ?? 'id'] as string;
    const init: Record<string, unknown> = {};
    for (const fld of config.fields) {
      const raw = (config.transformIn ? config.transformIn(row) : row)[fld.key];
      init[fld.key] = fld.type === 'checkbox' ? Boolean(raw) : raw == null ? '' : raw;
    }
    setForm(init); setEditing(row); setCreating(false);
  }

  async function save() {
    setBusy(true);
    try {
      const id = editing ? editing[config.idKey ?? 'id'] as string : null;
      let payload = { ...form };
      for (const fld of config.fields) {
        if (fld.type === 'number') payload[fld.key] = Number(payload[fld.key] ?? 0);
        if (fld.type === 'date' && payload[fld.key] === '') payload[fld.key] = null;
      }
      if (config.transformOut) payload = config.transformOut(payload);
      if (id) {
        await apiFetch(config.endpoint, { method: 'PATCH', body: JSON.stringify({ id, ...payload }) });
        toast(rtl ? 'تم الحفظ' : 'Saved');
      } else {
        await apiFetch(config.endpoint, { method: 'POST', body: JSON.stringify(payload) });
        toast(rtl ? 'تم الإنشاء' : 'Created');
      }
      setEditing(null); setCreating(false);
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  async function remove(row: Row) {
    if (!window.confirm(rtl ? 'هل أنت متأكد؟' : 'Are you sure?')) return;
    setBusy(true);
    try {
      const id = row[config.idKey ?? 'id'] as string;
      const url = `${config.endpoint}?${config.deleteIdParam ?? 'id'}=${encodeURIComponent(id)}`;
      await apiFetch(url, { method: 'DELETE' });
      toast(rtl ? 'تم الحذف' : 'Deleted');
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  const t = (ar: string, en: string) => (rtl ? ar : en);

  return (
    <div>
      <ToastHost />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-ink-900">{t(config.titleAr, config.titleEn)}</h1>
          {(config.descAr || config.descEn) && <p className="tiny-note mt-0.5">{t(config.descAr ?? '', config.descEn ?? '')}</p>}
        </div>
        <div className="flex gap-2">
          <input className="input w-52" placeholder={t('بحث…', 'Search…')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label={t('بحث', 'Search')} />
          {!config.disableCreate && <button className="btn-primary btn-sm" onClick={openCreate}>{t('+ إضافة', '+ New')}</button>}
        </div>
      </div>

      {!rows ? (
        <div className="card mt-4"><TableSkeleton rows={6} cols={Math.min(6, config.columns.length)} /></div>
      ) : rows.length === 0 ? (
        <div className="card mt-4"><EmptyState title={t('لا توجد بيانات', 'No data yet')} /></div>
      ) : (
        <div className="card mt-4 overflow-x-auto p-0">
          <table className="table">
            <thead><tr>
              {config.columns.map((c) => <th key={c.key}>{t(c.labelAr, c.labelAr)}</th>)}
              <th>{t('إجراءات', 'Actions')}</th>
            </tr></thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={String(row[config.idKey ?? 'id'] ?? i)}>
                  {config.columns.map((c) => <td key={c.key} className={c.type === 'number' ? 'num' : ''}>{cell(row, c)}</td>)}
                  <td>
                    <div className="flex gap-1">
                      <button className="btn-ghost btn-sm" onClick={() => openEdit(row)}>{t('تعديل', 'Edit')}</button>
                      {!config.disableDelete && <button className="btn-ghost btn-sm text-red-600" onClick={() => remove(row)}>{t('حذف', 'Delete')}</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > 25 && (
        <div className="mt-3 flex items-center justify-center gap-2">
          <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('السابق', 'Prev')}</button>
          <span className="num text-xs">{page} / {Math.ceil(total / 25)}</span>
          <button className="btn-ghost btn-sm" disabled={page >= Math.ceil(total / 25)} onClick={() => setPage((p) => p + 1)}>{t('التالي', 'Next')}</button>
        </div>
      )}

      {(creating || editing) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) { setCreating(false); setEditing(null); } }}>
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" role="dialog" aria-modal="true">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">{editing ? t('تعديل', 'Edit') : t('إضافة جديد', 'Create new')}</h2>
              <button className="text-sm font-bold text-ink-400" onClick={() => { setCreating(false); setEditing(null); }} aria-label="close">✕</button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {config.fields.filter((f) => !f.readOnly).map((fld) => (
                <label key={fld.key} className={`block ${fld.half ? '' : 'sm:col-span-2'}`}>
                  <span className="label">{fld.labelAr}{fld.required ? ' *' : ''}</span>
                  {fld.type === 'textarea' || fld.type === 'json' ? (
                    <textarea
                      className="input" rows={fld.type === 'json' ? 4 : 3}
                      value={String(form[fld.key] ?? '')}
                      onChange={(e) => setForm({ ...form, [fld.key]: e.target.value })}
                      placeholder={fld.placeholder ?? (fld.type === 'json' ? '[...] ' : '')}
                    />
                  ) : fld.type === 'select' ? (
                    <select className="select" value={String(form[fld.key] ?? '')} onChange={(e) => setForm({ ...form, [fld.key]: e.target.value })}>
                      {fld.options?.map((o) => <option key={o.value} value={o.value}>{o.labelAr}</option>)}
                    </select>
                  ) : fld.type === 'checkbox' ? (
                    <input type="checkbox" className="mt-2" checked={Boolean(form[fld.key])} onChange={(e) => setForm({ ...form, [fld.key]: e.target.checked })} />
                  ) : (
                    <input
                      className="input" type={fld.type === 'number' ? 'number' : fld.type === 'date' ? 'datetime-local' : 'text'}
                      value={String(form[fld.key] ?? '')}
                      onChange={(e) => setForm({ ...form, [fld.key]: e.target.value })}
                      step={fld.type === 'number' ? 'any' : undefined}
                    />
                  )}
                </label>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => { setCreating(false); setEditing(null); }}>{t('إلغاء', 'Cancel')}</button>
              <button className="btn-primary" onClick={save} disabled={busy}>{busy ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ', 'Save')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

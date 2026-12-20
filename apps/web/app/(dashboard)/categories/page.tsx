'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { Dialog, EmptyState, ErrorState, Field, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Cat = { id: string; nameAr: string; nameEn: string; productsCount: number };

export default function CategoriesPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'categories.manage');
  const [items, setItems] = useState<Cat[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<{ open: boolean; id?: string; nameAr: string; nameEn: string }>({ open: false, nameAr: '', nameEn: '' });

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<{ items: Cat[] }>('/api/v1/categories');
      setItems(res.items);
    } catch {
      setError(d.errors.network);
    }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function save() {
    if (modal.nameAr.trim().length < 2 || modal.nameEn.trim().length < 2) return;
    try {
      if (modal.id) {
        await apiFetch('/api/v1/categories', { method: 'PATCH', body: JSON.stringify({ id: modal.id, nameAr: modal.nameAr, nameEn: modal.nameEn }) });
      } else {
        await apiFetch('/api/v1/categories', { method: 'POST', body: JSON.stringify({ nameAr: modal.nameAr, nameEn: modal.nameEn }) });
      }
      toast(d.common.saved);
      setModal({ open: false, nameAr: '', nameEn: '' });
      await load();
    } catch (e) {
      toast(errCode(e) === 'VALIDATION_ERROR' ? d.common.savedFailed : d.errors.network, 'err');
    }
  }

  async function remove(c: Cat) {
    if (!window.confirm(d.categories.deleteConfirm)) return;
    try {
      await apiFetch(`/api/v1/categories?id=${c.id}`, { method: 'DELETE' });
      toast(d.common.deleted);
      await load();
    } catch (e) {
      toast(errCode(e) === 'HAS_PRODUCTS' ? d.categories.hasProducts : d.common.savedFailed, 'err');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.categories.title}</h1>
          <p className="page-sub">{d.categories.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={() => setModal({ open: true, nameAr: '', nameEn: '' })}>+ {d.categories.addTitle}</button> : null}
      </div>

      <div className="card">
        {error ? <ErrorState message={error} onRetry={load} retryLabel={d.states.retry} />
         : !items ? <TableSkeleton rows={4} cols={3} />
         : items.length === 0 ? <EmptyState title={d.states.empty} hint={d.states.emptyHint} />
         : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{d.categories.nameAr}</th>
                  <th>{d.categories.nameEn}</th>
                  <th className="text-end">{d.categories.productsCount}</th>
                  {canManage ? <th className="text-end">{d.common.actions}</th> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td className="font-bold" dir="rtl">{c.nameAr}</td>
                    <td dir="ltr">{c.nameEn}</td>
                    <td className="num text-end">{c.productsCount}</td>
                    {canManage ? (
                      <td className="text-end">
                        <div className="flex justify-end gap-1.5">
                          <button className="btn-ghost btn-sm" onClick={() => setModal({ open: true, id: c.id, nameAr: c.nameAr, nameEn: c.nameEn })}>{d.common.edit}</button>
                          <button className="btn-danger btn-sm" disabled={c.productsCount > 0} onClick={() => remove(c)}>{d.common.delete}</button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={modal.open} title={modal.id ? d.common.edit : d.categories.addTitle} onClose={() => setModal({ open: false, nameAr: '', nameEn: '' })}>
        <div className="space-y-4">
          <Field label={d.categories.nameAr}>
            <input className="input" dir="rtl" value={modal.nameAr} onChange={(e) => setModal({ ...modal, nameAr: e.target.value })} />
          </Field>
          <Field label={d.categories.nameEn}>
            <input className="input" dir="ltr" value={modal.nameEn} onChange={(e) => setModal({ ...modal, nameEn: e.target.value })} />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setModal({ open: false, nameAr: '', nameEn: '' })}>{d.common.cancel}</button>
          <button className="btn-primary" onClick={save}>{d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

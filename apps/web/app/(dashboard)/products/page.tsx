'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, num } from '@/lib/format';
import { Badge, Dialog, EmptyState, ErrorState, Field, Pagination, StatusBadge, TableSkeleton } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type Product = { id: string; sku: string; nameAr: string; nameEn: string; price: number; cost: number; stock: number; status: string; createdAt: string; category: { id: string; nameAr: string; nameEn: string } | null };
type Cat = { id: string; nameAr: string; nameEn: string };
type ListResp = { items: Product[]; page: number; pageSize: number; total: number };

const emptyForm = { sku: '', nameAr: '', nameEn: '', descriptionAr: '', descriptionEn: '', categoryId: '', price: 0, cost: 0, stock: 0, status: 'ACTIVE' };

export default function ProductsPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canManage = hasPerm(meta, 'products.manage');

  const [data, setData] = useState<ListResp | null>(null);
  const [cats, setCats] = useState<Cat[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [lowStock, setLowStock] = useState(false);
  const [page, setPage] = useState(1);

  const [modal, setModal] = useState<{ open: boolean; id?: string }>({ open: false });
  const [form, setForm] = useState({ ...emptyForm });
  const [formErr, setFormErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      if (lowStock) params.set('lowStock', '1');
      const [list, catList] = await Promise.all([
        apiFetch<ListResp>(`/api/v1/products?${params}`),
        apiFetch<{ items: Cat[] }>('/api/v1/categories'),
      ]);
      setData(list);
      setCats(catList.items);
    } catch (e) {
      const code = errCode(e);
      setError(code === '403' ? d.errors['403'] : d.errors.network);
    }
  }, [d, page, q, status, category, lowStock]);

  useEffect(() => { load(); }, [load]);

  function openCreate() {
    setForm({ ...emptyForm });
    setFormErr({});
    setModal({ open: true });
  }
  function openEdit(p: Product) {
    setForm({
      sku: p.sku, nameAr: p.nameAr, nameEn: p.nameEn,
      descriptionAr: '', descriptionEn: '',
      categoryId: p.category?.id ?? '', price: p.price, cost: p.cost, stock: p.stock, status: p.status,
    });
    setFormErr({});
    setModal({ open: true, id: p.id });
  }

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (form.sku.trim().length < 2) e.sku = d.common.required;
    if (form.nameAr.trim().length < 2) e.nameAr = d.common.required;
    if (form.nameEn.trim().length < 2) e.nameEn = d.common.required;
    if (form.price <= 0) e.price = d.common.required;
    setFormErr(e);
    return Object.keys(e).length === 0;
  }

  async function save() {
    if (!validate()) return;
    setBusy(true);
    try {
      if (modal.id) {
        await apiFetch('/api/v1/products', { method: 'PATCH', body: JSON.stringify({ id: modal.id, ...form }) });
      } else {
        await apiFetch('/api/v1/products', { method: 'POST', body: JSON.stringify(form) });
      }
      toast(d.common.saved);
      setModal({ open: false });
      await load();
    } catch (err) {
      const code = errCode(err);
      if (code === 'SKU_TAKEN') setFormErr({ sku: d.products.skuTaken });
      else toast(code === 'VALIDATION_ERROR' ? d.common.savedFailed : ((d.errors as unknown as Record<string, string>)[code] ?? d.common.savedFailed), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Product) {
    if (!window.confirm(d.products.deleteConfirm)) return;
    try {
      const res = await apiFetch<{ deleted?: boolean; archived?: boolean }>(`/api/v1/products?id=${p.id}`, { method: 'DELETE' });
      toast(res.archived ? d.products.deleted : d.common.deleted);
      await load();
    } catch (err) {
      toast(errCode(err) === 'HAS_ORDER_HISTORY' ? d.customers.hasRecords : d.common.savedFailed, 'err');
    }
  }

  const set = (k: keyof typeof form, type: 'str' | 'num' = 'str') =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [k]: type === 'num' ? Number(e.target.value) : e.target.value });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{d.products.title}</h1>
          <p className="page-sub">{d.products.sub}</p>
        </div>
        {canManage ? <button className="btn-primary" onClick={openCreate}>+ {d.products.addTitle}</button> : null}
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="q">{d.common.search}</label>
          <input id="q" className="input" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={d.common.search} />
        </div>
        <div className="w-44">
          <label className="label" htmlFor="st">{d.common.status}</label>
          <select id="st" className="select" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">{d.common.all}</option>
            {['ACTIVE', 'DRAFT', 'ARCHIVED'].map((s) => <option key={s} value={s}>{(d.products as unknown as Record<string, string>)[`status${s}`] ?? s}</option>)}
          </select>
        </div>
        <div className="w-44">
          <label className="label" htmlFor="cat">{d.products.category}</label>
          <select id="cat" className="select" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
            <option value="">{d.common.all}</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{locale === 'en' ? c.nameEn : c.nameAr}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm font-bold text-ink-700">
          <input type="checkbox" checked={lowStock} onChange={(e) => { setLowStock(e.target.checked); setPage(1); }} />
          {d.products.lowStock}
        </label>
      </div>

      <div className="card">
        {error ? <ErrorState message={error} onRetry={load} retryLabel={d.states.retry} />
         : !data ? <TableSkeleton rows={6} cols={5} />
         : data.items.length === 0 ? <EmptyState title={d.states.empty} hint={d.states.emptyHint} />
         : (
          <>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{d.products.sku}</th>
                    <th>{d.common.name}</th>
                    <th>{d.products.category}</th>
                    <th className="text-end">{d.common.price}</th>
                    <th className="text-end">{d.products.stock}</th>
                    <th>{d.common.status}</th>
                    {canManage ? <th className="text-end">{d.common.actions}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((p) => (
                    <tr key={p.id}>
                      <td className="num font-bold">{p.sku}</td>
                      <td>{locale === 'en' ? p.nameEn : p.nameAr}</td>
                      <td>{p.category ? (locale === 'en' ? p.category.nameEn : p.category.nameAr) : '—'}</td>
                      <td className="num text-end">{money(p.price, locale, meta.tenant?.currency)}</td>
                      <td className="num text-end">
                        {p.stock === 0 ? <Badge tone="red">{d.products.outOfStock}</Badge>
                         : p.stock <= 15 ? <Badge tone="amber">{num(p.stock, locale)}</Badge>
                         : num(p.stock, locale)}
                      </td>
                      <td><StatusBadge status={p.status} d={d} /></td>
                      {canManage ? (
                        <td className="text-end">
                          <div className="flex justify-end gap-1.5">
                            <button className="btn-ghost btn-sm" onClick={() => openEdit(p)}>{d.common.edit}</button>
                            <button className="btn-danger btn-sm" onClick={() => remove(p)}>{d.common.delete}</button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage}
              labels={{ prev: d.common.prev, next: d.common.next, showing: d.common.showing, of: d.common.of, results: d.common.results }} />
          </>
        )}
      </div>

      <Dialog open={modal.open} title={modal.id ? d.products.editTitle : d.products.addTitle} onClose={() => setModal({ open: false })} wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={d.products.sku} error={formErr.sku}>
            <input className="input" value={form.sku} onChange={set('sku')} />
          </Field>
          <Field label={d.products.category}>
            <select className="select" value={form.categoryId} onChange={set('categoryId')}>
              <option value="">{d.common.none}</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{locale === 'en' ? c.nameEn : c.nameAr}</option>)}
            </select>
          </Field>
          <Field label={d.products.nameAr} error={formErr.nameAr}>
            <input className="input" value={form.nameAr} onChange={set('nameAr')} dir="rtl" />
          </Field>
          <Field label={d.products.nameEn} error={formErr.nameEn}>
            <input className="input" value={form.nameEn} onChange={set('nameEn')} dir="ltr" />
          </Field>
          <Field label={d.products.descAr}>
            <textarea className="textarea" value={form.descriptionAr} onChange={set('descriptionAr')} dir="rtl" />
          </Field>
          <Field label={d.products.descEn}>
            <textarea className="textarea" value={form.descriptionEn} onChange={set('descriptionEn')} dir="ltr" />
          </Field>
          <Field label={`${d.common.price} (${d.common.currency})`} error={formErr.price}>
            <input className="input num" type="number" min="0" step="0.01" value={form.price} onChange={set('price', 'num')} />
          </Field>
          <Field label={d.products.cost}>
            <input className="input num" type="number" min="0" step="0.01" value={form.cost} onChange={set('cost', 'num')} />
          </Field>
          <Field label={d.products.stock}>
            <input className="input num" type="number" min="0" step="1" value={form.stock} onChange={set('stock', 'num')} />
          </Field>
          <Field label={d.common.status}>
            <select className="select" value={form.status} onChange={set('status')}>
              {['ACTIVE', 'DRAFT', 'ARCHIVED'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setModal({ open: false })}>{d.common.cancel}</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? d.common.loading : d.common.save}</button>
        </div>
      </Dialog>
    </div>
  );
}

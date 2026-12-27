'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { EmptyState, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Image = { id: string; url: string; alt: string; isMain: boolean; position: number };
type Video = { id: string; url: string; provider: string; posterUrl: string | null; title: string | null; caption: string | null; position: number };
type Product = {
  id: string; sku: string; slug: string; nameAr: string; nameEn: string; status: string;
  price: number; offerPrice: number | null; vatRate: number; stock: number; weightKg: number;
  productType: string; licenseType: string | null; subscriptionPeriod: string | null; availability: string; quoteOnly: boolean; featured: boolean;
  categoryId: string | null; category: { id: string; nameAr: string; nameEn: string } | null;
  shortDescAr: string | null; shortDescEn: string | null;
  descriptionAr: string | null; descriptionEn: string | null;
  fullDescAr: string | null; fullDescEn: string | null;
  problemAr: string | null; problemEn: string | null;
  targetCustomerAr: string | null; targetCustomerEn: string | null;
  featuresAr: string; featuresEn: string; specs: string;
  requirementsAr: string | null; requirementsEn: string | null;
  warrantyAr: string | null; warrantyEn: string | null; supportAr: string | null; supportEn: string | null;
  trainingAr: string | null; trainingEn: string | null;
  deliveryEstimateAr: string | null; deliveryEstimateEn: string | null;
  returnTermsAr: string | null; returnTermsEn: string | null;
  purchaseTermsAr: string | null; purchaseTermsEn: string | null;
  installationTermsAr: string | null; installationTermsEn: string | null;
  deliveryTermsAr: string | null; deliveryTermsEn: string | null;
  renewalTermsAr: string | null; renewalTermsEn: string | null;
  customerNotesEnabled: boolean; seoTitle: string | null; seoDescription: string | null;
  images: Image[]; videos: Video[];
  _count: { orderItems: number; reviews: number; trainingOptions: number };
};
type Category = { id: string; nameAr: string; nameEn: string };

const emptyForm = {
  sku: '', slug: '', nameAr: '', nameEn: '', categoryId: '', productType: 'SOFTWARE',
  shortDescAr: '', shortDescEn: '', descriptionAr: '', descriptionEn: '',
  fullDescAr: '', fullDescEn: '', problemAr: '', problemEn: '', targetCustomerAr: '', targetCustomerEn: '',
  featuresAr: '[]', featuresEn: '[]', specs: '[]', requirementsAr: '', requirementsEn: '',
  price: 0, offerPrice: '', vatRate: 0.15, stock: 0, weightKg: 0,
  licenseType: 'NONE', subscriptionPeriod: 'NONE',
  warrantyAr: '', warrantyEn: '', supportAr: '', supportEn: '', trainingAr: '', trainingEn: '',
  deliveryEstimateAr: '', deliveryEstimateEn: '', returnTermsAr: '', returnTermsEn: '',
  purchaseTermsAr: '', purchaseTermsEn: '', installationTermsAr: '', installationTermsEn: '',
  deliveryTermsAr: '', deliveryTermsEn: '', renewalTermsAr: '', renewalTermsEn: '',
  customerNotesEnabled: true, availability: 'IN_STOCK', quoteOnly: false, featured: false,
  status: 'DRAFT', seoTitle: '', seoDescription: '',
};

const f = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);
const statusTone: Record<string, 'green' | 'gray' | 'red'> = { ACTIVE: 'green', DRAFT: 'gray', ARCHIVED: 'red' };

export default function ProductsClient({ rtl, canCreate, canArchive }: { rtl: boolean; canCreate: boolean; canArchive: boolean }) {
  const [rows, setRows] = useState<Product[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [cats, setCats] = useState<Category[]>([]);
  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<typeof emptyForm>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'basic' | 'desc' | 'terms' | 'media'>('basic');
  const [newImgUrl, setNewImgUrl] = useState('');
  const [newImgAlt, setNewImgAlt] = useState('');
  const [newVid, setNewVid] = useState({ url: '', provider: 'URL', posterUrl: '', title: '', caption: '' });

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      const res = await apiFetch<{ items: Product[]; total: number }>(`/api/v1/admin/store/products?${params}`);
      setRows(res.items); setTotal(res.total);
    } catch (e) { toast(errCode(e), 'err'); setRows([]); }
  }, [q, status, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { apiFetch<{ items: Category[] }>('/api/v1/admin/store/categories?pageSize=100').then((r) => setCats(r.items)).catch(() => {}); }, []);

  const t = (ar: string, en: string) => (rtl ? ar : en);

  function openCreate() { setForm(emptyForm); setCreating(true); setEditing(null); setTab('basic'); }
  function openEdit(p: Product) {
    setForm({
      sku: p.sku, slug: p.slug, nameAr: p.nameAr, nameEn: p.nameEn, categoryId: p.categoryId ?? '', productType: p.productType,
      shortDescAr: p.shortDescAr ?? '', shortDescEn: p.shortDescEn ?? '', descriptionAr: p.descriptionAr ?? '', descriptionEn: p.descriptionEn ?? '',
      fullDescAr: p.fullDescAr ?? '', fullDescEn: p.fullDescEn ?? '', problemAr: p.problemAr ?? '', problemEn: p.problemEn ?? '',
      targetCustomerAr: p.targetCustomerAr ?? '', targetCustomerEn: p.targetCustomerEn ?? '',
      featuresAr: p.featuresAr || '[]', featuresEn: p.featuresEn || '[]', specs: p.specs || '[]',
      requirementsAr: p.requirementsAr ?? '', requirementsEn: p.requirementsEn ?? '',
      price: p.price, offerPrice: p.offerPrice != null ? String(p.offerPrice) : '', vatRate: Number(p.vatRate.toFixed(4)), stock: p.stock, weightKg: p.weightKg,
      licenseType: p.licenseType ?? 'NONE', subscriptionPeriod: p.subscriptionPeriod ?? 'NONE',
      warrantyAr: p.warrantyAr ?? '', warrantyEn: p.warrantyEn ?? '', supportAr: p.supportAr ?? '', supportEn: p.supportEn ?? '',
      trainingAr: p.trainingAr ?? '', trainingEn: p.trainingEn ?? '',
      deliveryEstimateAr: p.deliveryEstimateAr ?? '', deliveryEstimateEn: p.deliveryEstimateEn ?? '',
      returnTermsAr: p.returnTermsAr ?? '', returnTermsEn: p.returnTermsEn ?? '',
      purchaseTermsAr: p.purchaseTermsAr ?? '', purchaseTermsEn: p.purchaseTermsEn ?? '',
      installationTermsAr: p.installationTermsAr ?? '', installationTermsEn: p.installationTermsEn ?? '',
      deliveryTermsAr: p.deliveryTermsAr ?? '', deliveryTermsEn: p.deliveryTermsEn ?? '',
      renewalTermsAr: p.renewalTermsAr ?? '', renewalTermsEn: p.renewalTermsEn ?? '',
      customerNotesEnabled: p.customerNotesEnabled, availability: p.availability,
      quoteOnly: p.quoteOnly, featured: p.featured, status: p.status,
      seoTitle: p.seoTitle ?? '', seoDescription: p.seoDescription ?? '',
    });
    setEditing(p); setCreating(false); setTab('basic');
  }

  async function save() {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        ...form,
        price: Number(form.price), vatRate: Number(form.vatRate), stock: Number(form.stock), weightKg: Number(form.weightKg),
        offerPrice: form.offerPrice === '' ? null : Number(form.offerPrice),
        categoryId: form.categoryId || null,
        featuresAr: form.featuresAr || '[]', featuresEn: form.featuresEn || '[]', specs: form.specs || '[]',
      };
      delete payload.status;
      if (creating) {
        await apiFetch('/api/v1/admin/store/products', { method: 'POST', body: JSON.stringify({ ...payload, status: form.status }) });
        toast(t('تم إنشاء المنتج', 'Product created'));
      } else if (editing) {
        await apiFetch('/api/v1/admin/store/products', { method: 'PATCH', body: JSON.stringify({ id: editing.id, ...payload }) });
        toast(t('تم الحفظ — التغييرات مسجلة في سجل التدقيق', 'Saved — recorded in audit log'));
      }
      setCreating(false); setEditing(null);
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  async function action(p: Product, act: 'publish' | 'archive' | 'unpublish' | 'duplicate') {
    setBusy(true);
    try {
      await apiFetch('/api/v1/admin/store/products', { method: 'PATCH', body: JSON.stringify({ id: p.id, action: act }) });
      toast(t('تم التنفيذ', 'Done'));
      await load();
    } catch (e) { toast(errCode(e), 'err'); } finally { setBusy(false); }
  }

  async function addImage() {
    if (!editing || !newImgUrl.trim()) return;
    try {
      await apiFetch('/api/v1/admin/store/images', { method: 'POST', body: JSON.stringify({ productId: editing.id, url: newImgUrl.trim(), alt: newImgAlt, isMain: editing.images.length === 0 }) });
      setNewImgUrl(''); setNewImgAlt('');
      await load();
      toast(t('أضيفت الصورة', 'Image added'));
    } catch (e) { toast(errCode(e), 'err'); }
  }
  async function setMain(img: Image) {
    if (!editing) return;
    try { await apiFetch('/api/v1/admin/store/images', { method: 'PATCH', body: JSON.stringify({ id: img.id, isMain: true }) }); await load(); } catch (e) { toast(errCode(e), 'err'); }
  }
  async function removeImage(img: Image) {
    try { await apiFetch(`/api/v1/admin/store/images?id=${img.id}`, { method: 'DELETE' }); await load(); } catch (e) { toast(errCode(e), 'err'); }
  }
  async function addVideo() {
    if (!editing || !newVid.url.trim()) return;
    try {
      await apiFetch('/api/v1/admin/store/videos', { method: 'POST', body: JSON.stringify({ productId: editing.id, ...newVid, posterUrl: newVid.posterUrl || null, title: newVid.title || null, caption: newVid.caption || null }) });
      setNewVid({ url: '', provider: 'URL', posterUrl: '', title: '', caption: '' });
      await load();
      toast(t('أضيف الفيديو', 'Video added'));
    } catch (e) { toast(errCode(e), 'err'); }
  }
  async function removeVideo(v: Video) {
    try { await apiFetch(`/api/v1/admin/store/videos?id=${v.id}`, { method: 'DELETE' }); await load(); } catch (e) { toast(errCode(e), 'err'); }
  }

  const input = (label: string, key: keyof typeof emptyForm, type = 'text', half = false, step?: string) => (
    <label key={String(key)} className={`block ${half ? '' : 'sm:col-span-2'}`}>
      <span className="label">{label}</span>
      <input className="input" type={type} step={step} value={String(form[key] ?? '')} onChange={(e) => setForm({ ...form, [key]: type === 'number' ? Number(e.target.value) : e.target.value })} />
    </label>
  );
  const area = (label: string, key: keyof typeof emptyForm, rows = 3) => (
    <label key={String(key)} className="block sm:col-span-2">
      <span className="label">{label}</span>
      <textarea className="input" rows={rows} value={String(form[key] ?? '')} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );
  const check = (label: string, key: keyof typeof emptyForm) => (
    <label key={String(key)} className="flex items-center gap-2 sm:col-span-1">
      <input type="checkbox" checked={Boolean(form[key])} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />
      <span className="text-sm font-bold">{label}</span>
    </label>
  );

  return (
    <div>
      <ToastHost />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-ink-900">{t('المنتجات', 'Products')}</h1>
          <p className="tiny-note mt-0.5">{t('إنشاء/تعديل/نسخ/أرشفة/نشر — السعر الأساسي هنا هو مصدر الحقيقة الوحيد للتسعير.', 'Create/edit/duplicate/archive/publish — the base price here is the single pricing source of truth.')}</p>
        </div>
        <div className="flex gap-2">
          <input className="input w-48" placeholder={t('بحث…', 'Search…')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select className="select w-36" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">{t('كل الحالات', 'All statuses')}</option>
            <option value="ACTIVE">{t('منشور', 'Active')}</option>
            <option value="DRAFT">{t('مسودة', 'Draft')}</option>
            <option value="ARCHIVED">{t('مؤرشف', 'Archived')}</option>
          </select>
          {canCreate && <button className="btn-primary btn-sm" onClick={openCreate}>{t('+ منتج جديد', '+ New product')}</button>}
        </div>
      </div>

      {!rows ? <div className="card mt-4"><TableSkeleton rows={6} cols={6} /></div> : rows.length === 0 ? (
        <div className="card mt-4"><EmptyState title={t('لا توجد منتجات', 'No products')} /></div>
      ) : (
        <div className="card mt-4 overflow-x-auto p-0">
          <table className="table">
            <thead><tr>
              <th>{t('المنتج', 'Product')}</th><th>SKU</th><th>{t('السعر', 'Price')}</th><th>{t('سعر العرض', 'Offer')}</th><th>{t('المخزون', 'Stock')}</th><th>{t('الحالة', 'Status')}</th><th>{t('إجراءات', 'Actions')}</th>
            </tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="block font-black">{p.nameAr}</span>
                    <span className="block tiny-note">{p.nameEn}{p.category ? ` · ${p.category.nameAr}` : ''}</span>
                  </td>
                  <td className="num text-xs">{p.sku}</td>
                  <td className="num">{f(p.price)}</td>
                  <td className="num">{p.offerPrice != null ? f(p.offerPrice) : '—'}</td>
                  <td className="num">{p.stock}</td>
                  <td><Badge tone={statusTone[p.status] ?? 'gray'}>{p.status}</Badge></td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      <button className="btn-ghost btn-sm" onClick={() => openEdit(p)}>{t('تعديل', 'Edit')}</button>
                      {p.status !== 'ACTIVE' && <button className="btn-ghost btn-sm text-green-700" onClick={() => action(p, 'publish')}>{t('نشر', 'Publish')}</button>}
                      {p.status === 'ACTIVE' && <button className="btn-ghost btn-sm" onClick={() => action(p, 'unpublish')}>{t('إلغاء النشر', 'Unpublish')}</button>}
                      {canCreate && <button className="btn-ghost btn-sm" onClick={() => action(p, 'duplicate')}>{t('نسخة', 'Duplicate')}</button>}
                      {canArchive && p.status !== 'ARCHIVED' && <button className="btn-ghost btn-sm text-red-600" onClick={() => action(p, 'archive')}>{t('أرشفة', 'Archive')}</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > 20 && (
        <div className="mt-3 flex items-center justify-center gap-2">
          <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('السابق', 'Prev')}</button>
          <span className="num text-xs">{page} / {Math.ceil(total / 20)}</span>
          <button className="btn-ghost btn-sm" disabled={page >= Math.ceil(total / 20)} onClick={() => setPage((p) => p + 1)}>{t('التالي', 'Next')}</button>
        </div>
      )}

      {(creating || editing) && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) { setCreating(false); setEditing(null); } }}>
          <div className="my-6 w-full max-w-3xl rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">{creating ? t('منتج جديد', 'New product') : `${t('تعديل', 'Edit')}: ${editing?.nameAr}`}</h2>
              <button className="text-sm font-bold text-ink-400" onClick={() => { setCreating(false); setEditing(null); }} aria-label="close">✕</button>
            </div>
            <div className="mt-3 flex gap-1">
              {([['basic', 'أساسي', 'Basic'], ['desc', 'الوصف والمحتوى', 'Content'], ['terms', 'الشروط', 'Terms'], ['media', 'الوسائط', 'Media']] as const).map(([id, ar, en]) => (
                <button key={id} onClick={() => setTab(id)} className={`chip ${tab === id ? '!bg-sanad-600 !text-white' : ''}`}>{t(ar, en)}</button>
              ))}
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {tab === 'basic' && (
                <>
                  {input('SKU *', 'sku', 'text', true)}
                  {input('Slug *', 'slug', 'text', true)}
                  {input('الاسم (عربي) *', 'nameAr', 'text', true)}
                  {input('الاسم (إنجليزي) *', 'nameEn', 'text', true)}
                  <label className="block sm:col-span-1">
                    <span className="label">التصنيف</span>
                    <select className="select" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                      <option value="">—</option>
                      {cats.map((c) => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
                    </select>
                  </label>
                  <label className="block sm:col-span-1">
                    <span className="label">نوع المنتج</span>
                    <select className="select" value={form.productType} onChange={(e) => setForm({ ...form, productType: e.target.value })}>
                      <option value="HARDWARE">{t('أجهزة', 'Hardware')}</option>
                      <option value="SOFTWARE">{t('برمجيات', 'Software')}</option>
                      <option value="SERVICE">{t('خدمات', 'Service')}</option>
                      <option value="BUNDLE">{t('باقة', 'Bundle')}</option>
                    </select>
                  </label>
                  {input('السعر الأساسي (ر.س) *', 'price', 'number', true, 'any')}
                  {input('سعر العرض (اختياري)', 'offerPrice', 'number', true, 'any')}
                  {input('نسبة الضريبة (0.15)', 'vatRate', 'number', true, 'any')}
                  {input('المخزون', 'stock', 'number', true)}
                  {input('الوزن (كجم)', 'weightKg', 'number', true, 'any')}
                  {input('التوفر', 'availability', 'text', true)}
                  {check('طلب عرض سعر فقط (CTA = عرض سعر)', 'quoteOnly')}
                  {check('منتج مميز', 'featured')}
                  {check('تمكين ملاحظات العميل', 'customerNotesEnabled')}
                  {creating && (
                    <label className="block sm:col-span-1">
                      <span className="label">الحالة</span>
                      <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as string })}>
                        <option value="DRAFT">{t('مسودة', 'Draft')}</option>
                        <option value="ACTIVE">{t('منشور', 'Published')}</option>
                      </select>
                    </label>
                  )}
                  {input('عنوان SEO', 'seoTitle')}
                  {area('وصف SEO', 'seoDescription', 2)}
                </>
              )}
              {tab === 'desc' && (
                <>
                  {area('وصف قصير (عربي)', 'shortDescAr', 2)}
                  {area('وصف قصير (إنجليزي)', 'shortDescEn', 2)}
                  {area('الوصف الكامل (عربي — HTML آمن)', 'fullDescAr', 5)}
                  {area('الوصف الكامل (إنجليزي)', 'fullDescEn', 5)}
                  {area('المشكلة المحلولة (عربي)', 'problemAr', 2)}
                  {area('المشكلة المحلولة (إنجليزي)', 'problemEn', 2)}
                  {area('العميل المستهدف (عربي)', 'targetCustomerAr', 2)}
                  {area('العميل المستهدف (إنجليزي)', 'targetCustomerEn', 2)}
                  {area('المزايا (عربي — JSON مصفوفة)', 'featuresAr', 3)}
                  {area('المزايا (إنجليزي — JSON)', 'featuresEn', 3)}
                  {area('المواصفات (JSON: [{labelAr,labelEn,valueAr,valueEn}])', 'specs', 4)}
                  {area('المتطلبات', 'requirementsAr', 2)}
                </>
              )}
              {tab === 'terms' && (
                <>
                  {area('شروط الشراء', 'purchaseTermsAr', 2)}
                  {area('شروط الترخيص/الاشتراك', 'licenseType', 1)}
                  {area('شروط التجديد', 'renewalTermsAr', 2)}
                  {area('الضمان', 'warrantyAr', 2)}
                  {area('التركيب', 'installationTermsAr', 2)}
                  {area('الشحن والتسليم', 'deliveryTermsAr', 2)}
                  {area('الاسترجاع والاسترداد', 'returnTermsAr', 2)}
                  {area('الدعم الفني', 'supportAr', 2)}
                  {area('التدريب (نص افتراضي)', 'trainingAr', 2)}
                  {area('التسليم المتوقع', 'deliveryEstimateAr', 2)}
                </>
              )}
              {tab === 'media' && (
                <>
                  {!editing ? (
                    <p className="tiny-note sm:col-span-2">{t('الوسائط تُدار بعد حفظ المنتج — احفظ ثم عدّل لإضافة الصور والفيديو.', 'Media is managed after saving — save the product, then edit to add images/videos.')}</p>
                  ) : (
                    <>
                      <div className="sm:col-span-2">
                        <h3 className="text-sm font-black">{t('معرض الصور', 'Image gallery')}</h3>
                        <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
                          {editing.images.map((img) => (
                            <li key={img.id} className="relative">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={img.url} alt={img.alt} className="h-20 w-full rounded-lg object-cover" />
                              <span className="absolute top-1 start-1 rounded bg-black/60 px-1 text-[9px] font-bold text-white">{img.isMain ? 'MAIN' : img.position}</span>
                              <div className="mt-1 flex gap-1">
                                {!img.isMain && <button className="chip !px-1.5 !text-[10px]" onClick={() => setMain(img)}>{t('رئيسية', 'Main')}</button>}
                                <button className="chip !px-1.5 !text-[10px] !text-red-600" onClick={() => removeImage(img)}>{t('حذف', 'Del')}</button>
                              </div>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-2 flex gap-2">
                          <input className="input flex-1" placeholder="/img/... أو URL" value={newImgUrl} onChange={(e) => setNewImgUrl(e.target.value)} />
                          <input className="input w-40" placeholder={t('النص البديل Alt', 'Alt text')} value={newImgAlt} onChange={(e) => setNewImgAlt(e.target.value)} />
                          <button className="btn-outline btn-sm" onClick={addImage}>{t('إضافة', 'Add')}</button>
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <h3 className="mt-4 text-sm font-black">{t('الفيديو الترويجي', 'Promo video')}</h3>
                        <ul className="mt-2 space-y-2">
                          {editing.videos.map((v) => (
                            <li key={v.id} className="flex items-center justify-between rounded-lg border border-ink-100 p-2 text-sm">
                              <span><span className="block font-bold">{v.title ?? v.url}</span><span className="block tiny-note">{v.provider} · {v.url.slice(0, 50)}</span></span>
                              <button className="btn-ghost btn-sm text-red-600" onClick={() => removeVideo(v)}>{t('حذف', 'Del')}</button>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <input className="input" placeholder="Video URL / MP4" value={newVid.url} onChange={(e) => setNewVid({ ...newVid, url: e.target.value })} />
                          <input className="input" placeholder={t('عنوان', 'Title')} value={newVid.title} onChange={(e) => setNewVid({ ...newVid, title: e.target.value })} />
                          <input className="input" placeholder={t('صورة الغلاف (poster)', 'Poster image URL')} value={newVid.posterUrl} onChange={(e) => setNewVid({ ...newVid, posterUrl: e.target.value })} />
                          <input className="input" placeholder={t('تعليق', 'Caption')} value={newVid.caption} onChange={(e) => setNewVid({ ...newVid, caption: e.target.value })} />
                          <select className="select" value={newVid.provider} onChange={(e) => setNewVid({ ...newVid, provider: e.target.value })}>
                            <option value="URL">URL/MP4</option><option value="YOUTUBE">YouTube</option><option value="VIMEO">Vimeo</option>
                          </select>
                          <button className="btn-outline btn-sm" onClick={addVideo}>{t('إضافة فيديو', 'Add video')}</button>
                        </div>
                        <p className="tiny-note mt-1">{t('الفيدو لا يبدأ تلقائيًا بالصوت — يُحمّل عند الطلب فقط.', 'Videos never autoplay with sound — payload loads on demand.')}</p>
                      </div>
                    </>
                  )}
                </>
              )}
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

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch, errCode } from '@/lib/client/api';
import { TableSkeleton, EmptyState } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Video = { id: string; url: string; provider: string; title: string | null; caption: string | null };
type Product = { id: string; slug: string; sku: string; nameAr: string; nameEn: string; status: string; videos: Video[] };

/** Videos module (§5): cross-product video inventory. */
export default function VideosClient({ rtl }: { rtl: boolean }) {
  const [rows, setRows] = useState<Product[] | null>(null);
  useEffect(() => {
    apiFetch<{ items: Product[] }>('/api/v1/admin/store/products?pageSize=100')
      .then((r) => setRows(r.items.filter((p) => p.videos.length > 0)))
      .catch((e) => { toast(errCode(e), 'err'); setRows([]); });
  }, []);
  const t = (ar: string, en: string) => (rtl ? ar : en);
  return (
    <div>
      <ToastHost />
      <h1 className="text-xl font-black text-ink-900">{t('الفيديوهات', 'Videos')}</h1>
      <p className="tiny-note mt-0.5">{t('جرد الفيديوهات عبر المنتجات — الإضافة والتعديل من محرر المنتج (لا تشغيل تلقائي بالصوت).', 'Video inventory across products — add/edit via the product editor (no sound autoplay).')}</p>
      {!rows ? <div className="card mt-4"><TableSkeleton rows={3} cols={3} /></div> : rows.length === 0 ? (
        <div className="card mt-4"><EmptyState title={t('لا توجد فيديوهات — أضفها من محرر المنتجات', 'No videos — add via product editor')} /></div>
      ) : (
        <div className="card mt-4 overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>{t('المنتج', 'Product')}</th><th>{t('الفيديو', 'Video')}</th><th>{t('المزود', 'Provider')}</th><th>{t('الحالة', 'Status')}</th></tr></thead>
            <tbody>
              {rows.map((p) => p.videos.map((v) => (
                <tr key={v.id}>
                  <td><Link href={`/store/${p.slug}`} className="link font-bold">{p.nameAr}</Link><span className="block tiny-note">{p.sku}</span></td>
                  <td>{v.title ?? v.url.slice(0, 50)}<span className="block tiny-note">{v.caption}</span></td>
                  <td>{v.provider}</td>
                  <td>{p.status}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

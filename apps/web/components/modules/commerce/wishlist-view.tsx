'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/client/api';
import { EmptyState, TableSkeleton } from '@/components/ui/primitives';
import { ToastHost } from '@/components/ui/flash';
import BrandLogo from '@/components/ui/brand-logo';

type Item = { productId: string; slug: string; nameAr: string; nameEn: string; image: string | null; unitPriceSAR: number; savingsSAR: number; availability: string; quoteOnly: boolean; stock: number };
type Wishlist = { items: Item[] };

export default function WishlistView() {
  const [locale, setLocale] = useState<'ar' | 'en'>('ar');
  const [wl, setWl] = useState<Wishlist | null>(null);
  const rtl = locale === 'ar';

  const load = useCallback(async () => {
    setWl(await apiFetch<Wishlist>('/api/v1/store/wishlist?slug=snad-demo').catch(() => ({ items: [] })));
  }, []);
  useEffect(() => {
    const m = typeof document !== 'undefined' ? document.cookie.match(/sanad_locale=(\w+)/) : null;
    if (m) setLocale(m[1] === 'en' ? 'en' : 'ar');
    load();
  }, [load]);

  async function remove(productId: string) {
    await apiFetch(`/api/v1/store/wishlist?slug=snad-demo&productId=${productId}`, { method: 'DELETE' });
    await load();
  }

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="border-b border-ink-100 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center px-4">
          <Link href="/store" className="flex items-center gap-2.5"><BrandLogo height={40} priority /><span className="text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD STORE</span></Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-black text-ink-900">{rtl ? 'قائمة المفضلة' : 'Wishlist'}</h1>
        {!wl ? <div className="mt-6"><TableSkeleton rows={3} cols={3} /></div> : wl.items.length === 0 ? (
          <div className="card mt-6"><EmptyState title={rtl ? 'لا توجد عناصر محفوظة' : 'Nothing saved yet'} /></div>
        ) : (
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {wl.items.map((it) => (
              <li key={it.productId} className="card flex items-center gap-3 p-4">
                {it.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.image} alt={rtl ? it.nameAr : it.nameEn} loading="lazy" className="h-16 w-16 rounded-lg object-cover" width="64" height="64" />
                )}
                <div className="flex-1">
                  <Link href={`/store/${it.slug}`} className="text-sm font-black hover:text-sanad-700">{rtl ? it.nameAr : it.nameEn}</Link>
                  <p className="num tiny-note">{new Intl.NumberFormat('en-US').format(it.unitPriceSAR)} ر.س</p>
                </div>
                <button className="btn-ghost btn-sm text-red-600" onClick={() => remove(it.productId)}>{rtl ? 'إزالة' : 'Remove'}</button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

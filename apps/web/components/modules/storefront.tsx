'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Dict } from '@/lib/i18n';
import { apiFetch, errCode } from '@/lib/client/api';
import { money, num } from '@/lib/format';
import { Badge, EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';

type Catalog = {
  store: { nameAr: string; nameEn: string; currency: string; taxRate: number; slug: string };
  categories: { id: string; nameAr: string; nameEn: string }[];
  products: { id: string; sku: string; nameAr: string; nameEn: string; descriptionAr: string | null; descriptionEn: string | null; price: number; stock: number; category: { id: string; nameAr: string; nameEn: string } | null }[];
};

export default function StorefrontClient({ d, locale, slug }: { d: Dict; locale: string; slug: string }) {
  const router = useRouter();
  const rtl = locale === 'ar';
  const [data, setData] = useState<Catalog | null>(null);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [cartCount, setCartCount] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams({ slug });
      if (q) params.set('q', q);
      if (category) params.set('category', category);
      const res = await apiFetch<Catalog & { storeClosed?: boolean }>(`/api/v1/store/catalog?${params}`);
      if (res.storeClosed) { setClosed(true); return; }
      setData(res);
      const cart = await apiFetch<{ items: unknown[] }>(`/api/v1/store/cart?slug=${slug}`);
      setCartCount(cart.items.length);
    } catch (e) {
      setError(errCode(e) === 'STORE_NOT_AVAILABLE' ? d.store.storeClosed : d.errors.network);
    }
  }, [d, slug, q, category]);

  useEffect(() => { load(); }, [load]);

  async function addToCart(productId: string) {
    try {
      await apiFetch('/api/v1/store/cart', { method: 'POST', body: JSON.stringify({ slug, productId, qty: 1 }) });
      setCartCount((c) => c + 1);
      toast(d.store.qtyAdded);
    } catch (e) {
      toast(errCode(e) === 'STOCK_INSUFFICIENT' ? d.store.outOfStock : d.errors.network, 'err');
    }
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 px-4">
        <ToastHost />
        <div className="card max-w-md"><ErrorState message={error} /></div>
        <Link href="/" className="link mt-4">{d.errors.goHome}</Link>
      </div>
    );
  }

  if (closed || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50 px-4">
        <ToastHost />
        {!closed ? <TableSkeleton rows={4} cols={4} /> : <p className="text-lg font-black text-ink-700">{d.store.storeClosed}</p>}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link href="/store" className="flex items-center gap-2.5">
            <BrandLogo height={40} priority />
            <span>
              <span className="block text-base font-black leading-none text-ink-900">{rtl ? data.store.nameAr : data.store.nameEn}</span>
              <span className="block text-[10px] font-bold uppercase tracking-widest text-sanad-600">SNAD STORE</span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <LocaleSwitcherClient locale={rtl ? 'ar' : 'en'} className="chip" />
            <button className="btn-ghost btn-sm" onClick={() => router.push('/cart')} aria-label={d.store.cart}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M3 4h2l2.6 12.4A2 2 0 009.6 18h8.8a2 2 0 002-1.6L21 8H6M10 21a1 1 0 100-2 1 1 0 000 2zm7 0a1 1 0 100-2 1 1 0 000 2z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
              {d.store.cart}
              {cartCount > 0 ? <span className="num badge-red ms-1">{num(cartCount, locale)}</span> : null}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-52 flex-1">
            <label className="label" htmlFor="sq">{d.common.search}</label>
            <input id="sq" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={d.store.searchProducts} />
          </div>
          <div className="w-48">
            <label className="label" htmlFor="sc">{d.store.categories}</label>
            <select id="sc" className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">{d.store.allProducts}</option>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{rtl ? c.nameAr : c.nameEn}</option>)}
            </select>
          </div>
        </div>

        {data.products.length === 0 ? (
          <div className="card mt-6"><EmptyState title={d.store.noProducts} /></div>
        ) : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.products.map((p) => (
              <li key={p.id} className="card flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-extrabold text-ink-900">{rtl ? p.nameAr : p.nameEn}</h3>
                  <Badge tone="gray">{p.sku}</Badge>
                </div>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-700/70">{rtl ? p.descriptionAr : p.descriptionEn}</p>
                <p className="tiny-note mt-2">{p.category ? (rtl ? p.category.nameAr : p.category.nameEn) : ''}</p>
                <div className="mt-3 flex items-center justify-between">
                  <p className="num text-lg font-black text-sanad-700">{money(p.price, locale, data.store.currency)}</p>
                  {p.stock > 0 ? (
                    <button className="btn-primary btn-sm" onClick={() => addToCart(p.id)}>{d.store.addToCart}</button>
                  ) : (
                    <Badge tone="red">{d.store.outOfStock}</Badge>
                  )}
                </div>
                <p className="tiny-note mt-1">{p.stock > 0 ? `${d.store.inStock} (${num(p.stock, locale)})` : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </main>

      <footer className="border-t border-ink-100 bg-white py-6">
        <div className="mx-auto max-w-6xl px-4 text-center">
          <p className="tiny-note">{d.common.paymentsOff}</p>
          <p className="tiny-note mt-1">{d.landing.footerDemo}</p>
          <a href={`mailto:${d.common.supportEmail}`} className="mt-2 inline-block text-xs font-bold text-sanad-600" dir="ltr">{d.common.supportEmail}</a>
        </div>
      </footer>
    </div>
  );
}

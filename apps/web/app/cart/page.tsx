'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { money, num } from '@/lib/format';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';

type CartItem = { id: string; qty: number; product: { id: string; sku: string; nameAr: string; nameEn: string; price: number; stock: number } };
type Cart = { items: CartItem[]; subtotal: number; tax: number; total: number; currency: string };

const SLUG = 'sanad-demo';

export default function CartPage() {
  const { d, locale } = useDict();
  const rtl = locale === 'ar';
  const router = useRouter();
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCart(await apiFetch<Cart>(`/api/v1/store/cart?slug=${SLUG}`));
    } catch {
      setError(d.errors.network);
    }
  }, [d]);

  useEffect(() => { load(); }, [load]);

  async function setQty(item: CartItem, qty: number) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/store/cart', { method: 'PATCH', body: JSON.stringify({ slug: SLUG, itemId: item.id, qty }) });
      await load();
    } catch (e) {
      toast(errCode(e) === 'STOCK_INSUFFICIENT' ? d.store.outOfStock : d.errors.network, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(item: CartItem) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/store/cart?slug=${SLUG}&itemId=${item.id}`, { method: 'DELETE' });
      await load();
    } catch {
      toast(d.errors.network, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="border-b border-ink-100 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <Link href="/store" className="link">← {d.store.continueShopping}</Link>
          <LocaleSwitcherClient locale={rtl ? 'ar' : 'en'} className="chip" />
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="page-title mb-5">{d.store.cart}</h1>
        {error ? <div className="card"><ErrorState message={error} onRetry={load} retryLabel={d.states.retry} /></div>
         : !cart ? <div className="card"><TableSkeleton rows={4} cols={3} /></div>
         : cart.items.length === 0 ? (
          <div className="card">
            <EmptyState
              title={d.store.emptyCart}
              action={<Link href="/store" className="btn-primary mt-2">{d.store.continueShopping}</Link>}
            />
          </div>
         ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <ul className="card divide-y divide-ink-100 lg:col-span-2">
              {cart.items.map((it) => (
                <li key={it.id} className="flex items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{rtl ? it.product.nameAr : it.product.nameEn}</p>
                    <p className="tiny-note num">{it.product.sku} · {money(it.product.price, locale, cart.currency)}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button className="btn-ghost btn-sm" aria-label="-" disabled={busy} onClick={() => setQty(it, Math.max(1, it.qty - 1))}>−</button>
                    <span className="num w-8 text-center font-bold">{num(it.qty, locale)}</span>
                    <button className="btn-ghost btn-sm" aria-label="+" disabled={busy || it.qty >= it.product.stock} onClick={() => setQty(it, it.qty + 1)}>+</button>
                  </div>
                  <p className="num w-24 text-end font-black">{money(it.qty * it.product.price, locale, cart.currency)}</p>
                  <button className="btn-danger btn-sm" disabled={busy} onClick={() => removeItem(it)} aria-label={d.store.remove}>✕</button>
                </li>
              ))}
            </ul>
            <section className="card-p h-fit">
              <h2 className="font-extrabold text-ink-900">{d.store.orderSummary}</h2>
              <div className="mt-4 space-y-2 text-sm">
                <p className="flex justify-between"><span>{d.store.subtotalLabel}</span><span className="num">{money(cart.subtotal, locale, cart.currency)}</span></p>
                <p className="flex justify-between"><span>{d.store.taxLabel}</span><span className="num">{money(cart.tax, locale, cart.currency)}</span></p>
                <p className="flex justify-between border-t border-ink-100 pt-2 text-base font-black">
                  <span>{d.common.total}</span><span className="num">{money(cart.total, locale, cart.currency)}</span>
                </p>
              </div>
              <button className="btn-primary mt-5 w-full" onClick={() => router.push('/checkout')}>{d.store.checkout}</button>
              <p className="tiny-note mt-3">{d.store.codNote}</p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

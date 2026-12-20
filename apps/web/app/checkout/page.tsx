'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch, errCode } from '@/lib/client/api';
import { money } from '@/lib/format';
import { EmptyState, ErrorState, Field, TableSkeleton } from '@/components/ui/primitives';
import { toast, ToastHost } from '@/components/ui/flash';

type Cart = { items: { id: string; qty: number; product: { nameAr: string; nameEn: string; price: number } }[]; subtotal: number; tax: number; total: number; currency: string };
type CustomerOpt = { id: string; name: string; phone: string | null; city: string | null };

const SLUG = 'sanad-demo';

export default function CheckoutPage() {
  const { d, locale } = useDict();
  const rtl = locale === 'ar';
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [mode, setMode] = useState<'existing' | 'new'>('new');
  const [customerId, setCustomerId] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', city: '', email: '' });
  const [payment, setPayment] = useState<'COD' | 'BANK_TRANSFER'>('COD');
  const [note, setNote] = useState('');
  const [done, setDone] = useState<{ orderNo: string; total: number } | null>(null);

  useEffect(() => {
    apiFetch<Cart>(`/api/v1/store/cart?slug=${SLUG}`).then(setCart).catch(() => setError(d.errors.network));
    apiFetch<{ items: CustomerOpt[] }>('/api/v1/customers?pageSize=100')
      .then((c) => setCustomers(c.items))
      .catch(() => {});
  }, [d]);

  async function placeOrder() {
    if (!cart) return;
    if (mode === 'existing' && !customerId) { toast(d.store.requiredFields, 'err'); return; }
    if (mode === 'new' && (form.name.trim().length < 2 || form.phone.trim().length < 7 || form.city.trim().length < 2)) {
      toast(d.store.requiredFields, 'err');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        slug: SLUG,
        customerId: mode === 'existing' ? customerId : '',
        newCustomer: mode === 'new' ? { name: form.name.trim(), phone: form.phone.trim(), city: form.city.trim(), email: form.email.trim() } : undefined,
        paymentMethod: payment,
        note,
      };
      const res = await apiFetch<{ orderNo: string; total: number }>('/api/v1/store/checkout', {
        method: 'POST', body: JSON.stringify(payload),
      });
      setDone(res);
    } catch (e) {
      const code = errCode(e);
      toast(code === 'STOCK_INSUFFICIENT' ? d.orders.stockInsufficient : code === 'EMPTY_OR_INVALID_CART' ? d.store.emptyCart : d.common.savedFailed, 'err');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50 px-4" dir={rtl ? 'rtl' : 'ltr'}>
        <ToastHost />
        <div className="card max-w-md p-8 text-center">
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" aria-hidden className="mx-auto text-sanad-600">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.6" />
            <path d="M8 12.5l2.5 2.5L16 9.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h1 className="mt-4 text-xl font-black text-ink-900">{d.store.orderPlaced}</h1>
          <p className="mt-2 text-sm text-ink-700/70">{d.store.orderNoIs}: <span className="num font-black text-sanad-700">{done.orderNo}</span></p>
          <p className="num mt-1 font-bold">{money(done.total, locale)}</p>
          <p className="tiny-note mt-3">{d.store.trackHint}</p>
          <Link href="/store" className="btn-primary mt-5">{d.store.continueShopping}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink-50" dir={rtl ? 'rtl' : 'ltr'}>
      <ToastHost />
      <header className="border-b border-ink-100 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <Link href="/cart" className="link">← {d.store.cart}</Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="page-title mb-5">{d.store.checkout}</h1>
        {error ? <div className="card"><ErrorState message={error} retryLabel={d.states.retry} /></div>
         : !cart ? <div className="card"><TableSkeleton rows={3} cols={3} /></div>
         : cart.items.length === 0 ? (
          <div className="card"><EmptyState title={d.store.emptyCart} action={<Link href="/store" className="btn-primary mt-2">{d.store.continueShopping}</Link>} /></div>
         ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <section className="card-p space-y-4 lg:col-span-2">
              <h2 className="font-extrabold text-ink-900">{d.store.yourInfo}</h2>
              <div className="flex gap-2">
                <button className={`btn-sm ${mode === 'new' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMode('new')}>{d.store.newCustomerName}</button>
                <button className={`btn-sm ${mode === 'existing' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMode('existing')}>{d.store.existingCustomer}</button>
              </div>
              {mode === 'new' ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={d.common.name}>
                    <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </Field>
                  <Field label={d.store.customerPhone}>
                    <input className="input" dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  </Field>
                  <Field label={d.store.customerCity}>
                    <input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                  </Field>
                  <Field label={`${d.common.email} (${d.common.optional})`}>
                    <input className="input" dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </Field>
                </div>
              ) : (
                <Field label={d.common.customer}>
                  <select className="select" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                    <option value="">—</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name} {c.city ? `· ${c.city}` : ''}</option>)}
                  </select>
                </Field>
              )}
              <Field label={d.orders.paymentMethod}>
                <select className="select" value={payment} onChange={(e) => setPayment(e.target.value as 'COD' | 'BANK_TRANSFER')}>
                  <option value="COD">{d.orders.methodCOD}</option>
                  <option value="BANK_TRANSFER">{d.orders.methodBANK_TRANSFER}</option>
                </select>
              </Field>
              <Field label={d.store.orderNote}>
                <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <p className="rounded-lg bg-amber-50 p-3 text-xs font-bold text-amber-700">{d.store.codNote}</p>
            </section>

            <section className="card-p h-fit">
              <h2 className="font-extrabold text-ink-900">{d.store.orderSummary}</h2>
              <ul className="mt-3 space-y-1.5 text-sm text-ink-700">
                {cart.items.map((it) => (
                  <li key={it.id} className="flex justify-between gap-2">
                    <span className="truncate">{rtl ? it.product.nameAr : it.product.nameEn} × {it.qty}</span>
                    <span className="num">{money(it.qty * it.product.price, locale, cart.currency)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 space-y-2 border-t border-ink-100 pt-3 text-sm">
                <p className="flex justify-between"><span>{d.store.subtotalLabel}</span><span className="num">{money(cart.subtotal, locale, cart.currency)}</span></p>
                <p className="flex justify-between"><span>{d.store.taxLabel}</span><span className="num">{money(cart.tax, locale, cart.currency)}</span></p>
                <p className="flex justify-between border-t border-ink-100 pt-2 text-base font-black">
                  <span>{d.common.total}</span><span className="num">{money(cart.total, locale, cart.currency)}</span>
                </p>
              </div>
              <button className="btn-primary mt-5 w-full" onClick={placeOrder} disabled={busy}>
                {busy ? d.common.loading : d.store.placeOrder}
              </button>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

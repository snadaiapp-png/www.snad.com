'use client';

import { useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { toast } from '@/components/ui/flash';

/** Public quote request modal (§23) — from product page or cart. */
export default function QuoteRequestModal({ slug, source, items, title, rtl, onClose, budget }: {
  slug: string;
  source: 'PRODUCT' | 'CART' | 'ASSISTANT' | 'SMART_REQUEST';
  items: { productId: string; qty: number; trainingOptionId?: string | null }[];
  title?: string;
  rtl: boolean;
  onClose: () => void;
  budget?: number;
}) {
  const [form, setForm] = useState({ name: '', company: '', email: '', phone: '', city: '', country: 'SA', notes: '' });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ requestId: string } | null>(null);

  async function submit() {
    if (form.name.trim().length < 2 || (!form.email && !form.phone)) {
      toast(rtl ? 'الاسم ومعلومات التواصل (بريد أو جوال) مطلوبة' : 'Name + contact (email or phone) are required', 'err');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ requestId: string }>('/api/v1/store/quotes', {
        method: 'POST',
        body: JSON.stringify({
          slug, source, items,
          customer: { name: form.name, company: form.company, email: form.email, phone: form.phone, city: form.city, country: form.country },
          notes: form.notes,
          budget: budget ?? undefined,
        }),
      });
      setResult(res);
    } catch (e) {
      const code = errCode(e);
      toast(code === 'NO_VALID_PRODUCTS' ? (rtl ? 'المنتجات غير متاحة حاليًا' : 'Products unavailable') : (rtl ? 'تعذر إرسال الطلب' : 'Submission failed'), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        {result ? (
          <div className="text-center">
            <p className="text-3xl">✅</p>
            <h3 className="mt-2 text-lg font-black text-ink-900">{rtl ? 'تم استلام طلب عرض السعر' : 'Quote request received'}</h3>
            <p className="num mt-2 rounded-lg bg-ink-50 px-3 py-2 text-lg font-black tracking-wider text-sanad-700" dir="ltr">{result.requestId}</p>
            <p className="tiny-note mt-2">{rtl ? 'احتفظ بالرقم المرجعي — سيصلك عرض السعر الرسمي من فريق المبيعات (باصفحة قابلة للطباعة/PDF).' : 'Keep this reference — the sales team will send an official printable/PDF quotation.'}</p>
            <button className="btn-primary mt-4 w-full" onClick={onClose}>{rtl ? 'إغلاق' : 'Close'}</button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-ink-900">{rtl ? 'طلب عرض سعر' : 'Request a quote'}</h3>
              <button className="text-sm font-bold text-ink-400" onClick={onClose} aria-label="close">✕</button>
            </div>
            {title && <p className="tiny-note mt-1">{rtl ? 'المنتج:' : 'Product:'} {title}{items.length > 1 ? ` +${items.length - 1}` : ''}</p>}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <input className="input" placeholder={rtl ? 'الاسم *' : 'Name *'} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label={rtl ? 'الاسم' : 'Name'} />
              <input className="input" placeholder={rtl ? 'الشركة' : 'Company'} value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} aria-label={rtl ? 'الشركة' : 'Company'} />
              <input className="input" dir="ltr" type="email" placeholder={rtl ? 'البريد الإلكتروني' : 'Email'} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} aria-label={rtl ? 'البريد' : 'Email'} />
              <input className="input" dir="ltr" placeholder={rtl ? 'الجوال' : 'Phone'} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} aria-label={rtl ? 'الجوال' : 'Phone'} />
              <input className="input" placeholder={rtl ? 'المدينة' : 'City'} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} aria-label={rtl ? 'المدينة' : 'City'} />
              <select className="select" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} aria-label={rtl ? 'الدولة' : 'Country'}>
                <option value="SA">{rtl ? 'السعودية' : 'Saudi Arabia'}</option>
                <option value="AE">UAE</option><option value="KW">{rtl ? 'الكويت' : 'Kuwait'}</option>
                <option value="QA">{rtl ? 'قطر' : 'Qatar'}</option><option value="OM">{rtl ? 'عمان' : 'Oman'}</option>
              </select>
              <textarea className="input sm:col-span-2" rows={3} maxLength={500} placeholder={rtl ? 'ملاحظات — الكمية، موعد مناسب للتواصل، متطلبات إضافية…' : 'Notes — quantity, preferred contact time, extra requirements…'} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} aria-label={rtl ? 'ملاحظات' : 'Notes'} />
            </div>
            <p className="tiny-note mt-2">
              {rtl
                ? 'أدخل الاسم والبريد أو الجوال. يسجّل سند الطلب وحدث الإرسال وينبّه الفريق لإعداد العرض ومتابعته. لا ترسل بيانات دفع. للتواصل بشأن بياناتك '
                : 'Enter your name and either email or phone. SNAD records the request and submission event and alerts staff to prepare and follow up on your quote. Do not send payment details. For privacy inquiries, see '}
              <a className="underline" dir="ltr" href="/contact" target="_blank" rel="noopener noreferrer">{rtl ? 'صفحة التواصل' : 'Contact us'}</a>
            </p>
            <button className="btn-primary mt-3 w-full" onClick={submit} disabled={busy}>
              {busy ? (rtl ? 'جارٍ الإرسال…' : 'Sending…') : (rtl ? 'إرسال الطلب' : 'Send request')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

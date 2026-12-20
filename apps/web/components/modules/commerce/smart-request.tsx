'use client';

import { useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import { toast } from '@/components/ui/flash';

type SmartResult = {
  structured: { budget: number | null; wantsTraining: boolean; wantsSupport: boolean; wantsMultiBranch: boolean; wantsAI: boolean };
  matches: { slug: string; nameAr: string; nameEn: string; effectivePrice: number; reason: string }[];
  honestNote: string;
};

/** Smart Request (§32) — "قل لنا ماذا تحتاج" → structured → real products only. */
export default function SmartRequest({ slug, rtl, onOpenQuote }: { slug: string; rtl: boolean; onOpenQuote?: () => void }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<SmartResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (text.trim().length < 5) { toast(rtl ? 'اكتب احتياجك بتفصيل أكبر' : 'Describe your need in more detail', 'err'); return; }
    setBusy(true);
    try {
      const res = await apiFetch<SmartResult>('/api/v1/store/smart-request', { method: 'POST', body: JSON.stringify({ slug, text }) });
      setResult(res);
    } catch (e) {
      toast(errCode(e) || (rtl ? 'فشل الإرسال' : 'Failed'), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="smart-request" className="card mt-8 p-5">
      <h2 className="text-lg font-black text-ink-900">{rtl ? 'قل لنا ماذا تحتاج' : 'Tell us what you need'}</h2>
      <p className="tiny-note mt-1">{rtl ? 'اكتب احتياجك بأسلوبك الطبيعي وسنقترح منتجات متاحة فعلًا — لا نعرض منتجات غير موجودة.' : 'Describe your need naturally — we only suggest products that actually exist in the catalog.'}</p>
      <div className="mt-3 flex gap-2">
        <input
          className="input flex-1" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
          placeholder={rtl ? 'مثال: أحتاج نظام إدارة لمتجرين مع تدريب ودعم' : 'e.g. I need a management system for two stores with training and support'}
          aria-label={rtl ? 'احتياجك' : 'Your need'}
        />
        <button className="btn-primary btn-sm" style={{ background: 'var(--store-button, #0f766e)' }} onClick={submit} disabled={busy}>
          {busy ? (rtl ? 'جارٍ التحليل…' : 'Analyzing…') : (rtl ? 'تحليل الاحتياج' : 'Analyze')}
        </button>
      </div>
      {result && (
        <div className="mt-4 rounded-xl border border-ink-100 bg-ink-50/50 p-3">
          <p className="text-xs font-bold text-ink-700">{result.honestNote}</p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-3">
            {result.matches.map((m) => (
              <li key={m.slug} className="rounded-lg border border-ink-100 bg-white p-3">
                <p className="text-sm font-black text-ink-900">{rtl ? m.nameAr : m.nameEn}</p>
                <p className="num tiny-note mt-1">{new Intl.NumberFormat('en-US').format(m.effectivePrice)} {rtl ? 'ر.س' : 'SAR'}</p>
                <a href={`/store/${m.slug}`} className="link mt-1 inline-block text-xs">{rtl ? 'عرض المنتج' : 'View product'}</a>
              </li>
            ))}
          </ul>
          {result.matches.length === 0 && (
            <p className="mt-2 text-xs font-bold text-amber-600">{rtl ? 'سيتم تحويل طلبك لفريق المبيعات البشري.' : 'Your request will be escalated to human sales.'}</p>
          )}
        </div>
      )}
    </section>
  );
}

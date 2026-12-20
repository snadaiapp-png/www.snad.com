'use client';

import { useState } from 'react';
import { apiFetch, errCode } from '@/lib/client/api';
import Link from 'next/link';

type AssistantReply = {
  ar: string; en: string;
  sources: string[];
  products: { slug: string; nameAr: string; nameEn: string; effectivePrice: number; currency: string }[];
  action: { kind: string; productId?: string; qty?: number; slug?: string };
  escalated: boolean;
};

type Msg = { role: 'user' | 'bot'; ar: string; en: string; escalated?: boolean; products?: AssistantReply['products'] };

/** AI Commerce Assistant widget (§31) — answers from DB source of truth. */
export default function StoreAssistant({ slug, rtl, country, onClose }: { slug: string; rtl: boolean; country: string; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([{
    role: 'bot',
    ar: 'مرحبًا! أنا مساعد المتجر. اسألني عن الأسعار، العروض، الشحن، التدريب، أو صف احتياجك وسأقترح منتجات متاحة فعلًا.',
    en: 'Hi! Ask me about prices, offers, shipping, training — or describe your need and I will suggest real in-catalog products.',
  }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    setMsgs((m) => [...m, { role: 'user', ar: text, en: text }]);
    setInput('');
    setBusy(true);
    try {
      const reply = await apiFetch<AssistantReply>('/api/v1/store/assistant', {
        method: 'POST', body: JSON.stringify({ slug, message: text, country }),
      });
      setMsgs((m) => [...m, { role: 'bot', ar: reply.ar, en: reply.en, escalated: reply.escalated, products: reply.products }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'bot', ar: 'تعذر الاتصال — حاول مرة أخرى.', en: 'Connection failed — please retry.', escalated: false }]);
      void errCode(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-20 end-4 z-40 flex max-h-[70vh] w-[min(92vw,380px)] flex-col rounded-2xl border border-ink-100 bg-white shadow-2xl" role="dialog" aria-label={rtl ? 'المساعد الذكي' : 'AI Assistant'}>
      <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
        <p className="text-sm font-black text-ink-900">{rtl ? 'مساعد سند الذكي' : 'SNAD Assistant'}</p>
        <button className="text-xs font-bold text-ink-400" onClick={onClose} aria-label="close">✕</button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {msgs.map((m, i) => (
          <div key={i} className={`rounded-xl px-3 py-2 text-sm leading-relaxed ${m.role === 'user' ? 'bg-sanad-50 text-ink-900 ms-8' : 'bg-ink-50 text-ink-800 me-4'}`}>
            <p>{rtl ? m.ar : m.en}</p>
            {m.products && m.products.length > 0 && (
              <ul className="mt-2 space-y-1">
                {m.products.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/store/${p.slug}`} className="text-xs font-bold text-sanad-700 hover:underline">
                      → {rtl ? p.nameAr : p.nameEn}{p.effectivePrice > 0 ? ` — ${new Intl.NumberFormat('en-US').format(p.effectivePrice)} ${rtl ? 'ر.س' : 'SAR'}` : ''}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {m.escalated && <p className="mt-1 text-[10px] font-bold text-amber-600">{rtl ? 'تم التحويل لفريق المبيعات البشري' : 'Escalated to human sales'}</p>}
          </div>
        ))}
        {busy && <p className="tiny-note">{rtl ? 'يفكر…' : 'Thinking…'}</p>}
      </div>
      <div className="flex gap-2 border-t border-ink-100 p-3">
        <input
          className="input flex-1" value={input} onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
          placeholder={rtl ? 'اكتب سؤالك…' : 'Type your question…'}
          aria-label={rtl ? 'رسالتك' : 'Your message'}
        />
        <button className="btn-primary btn-sm" onClick={send} disabled={busy}>{rtl ? 'إرسال' : 'Send'}</button>
      </div>
    </div>
  );
}

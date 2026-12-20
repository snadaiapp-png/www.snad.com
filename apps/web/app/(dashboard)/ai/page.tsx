'use client';

import { useEffect, useState } from 'react';
import { useDict } from '@/components/providers/locale-context';
import { apiFetch } from '@/lib/client/api';
import { useSessionMeta, hasPerm } from '@/lib/client/session';
import { money, num } from '@/lib/format';
import { EmptyState, ErrorState, Field, TableSkeleton, Badge } from '@/components/ui/primitives';
import { toast } from '@/components/ui/flash';

type RecItem = { productId: string; nameAr: string; nameEn: string; price: number; reason: string; score: number };
type CustomerOpt = { id: string; name: string };

type Msg = { role: 'user' | 'bot'; text: string };

export default function AiPage() {
  const { d, locale } = useDict();
  const meta = useSessionMeta();
  const canUse = hasPerm(meta, 'ai.use');

  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [recs, setRecs] = useState<RecItem[] | null>(null);
  const [recBusy, setRecBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ items: CustomerOpt[] }>('/api/v1/customers?pageSize=100')
      .then((c) => { setCustomers(c.items); if (c.items[0]) setSelectedCustomer(c.items[0].id); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedCustomer) return;
    setRecBusy(true);
    apiFetch<{ items: RecItem[] }>(`/api/v1/ai/recommend?customerId=${selectedCustomer}`)
      .then((r) => setRecs(r.items))
      .catch(() => setRecs([]))
      .finally(() => setRecBusy(false));
  }, [selectedCustomer]);

  async function ask(q?: string) {
    const text = (q ?? question).trim();
    if (text.length < 2) return;
    setMessages((m) => [...m, { role: 'user', text }]);
    setQuestion('');
    setBusy(true);
    try {
      const res = await apiFetch<{ ar: string; en: string }>('/api/v1/ai/assistant', {
        method: 'POST', body: JSON.stringify({ question: text }),
      });
      setMessages((m) => [...m, { role: 'bot', text: locale === 'en' ? res.en : res.ar }]);
    } catch {
      setMessages((m) => [...m, { role: 'bot', text: d.errors.network }]);
    } finally {
      setBusy(false);
    }
  }

  if (!canUse) {
    return <div className="card"><ErrorState message={d.errors['403']} /></div>;
  }

  const examples = [d.ai.ex1, d.ai.ex2, d.ai.ex3, d.ai.ex4, d.ai.ex5];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">{d.ai.title}</h1>
        <p className="page-sub">{d.ai.sub}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Assistant */}
        <section className="card flex flex-col" aria-label={d.ai.assistant}>
          <div className="border-b border-ink-100 px-5 py-4">
            <h2 className="font-extrabold text-ink-900">{d.ai.assistant}</h2>
            <p className="tiny-note">{d.ai.disclaimer}</p>
          </div>
          <div className="min-h-64 flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-bold text-ink-700/60">{d.ai.tryExamples}:</p>
                <div className="flex flex-wrap gap-2">
                  {examples.map((ex) => (
                    <button key={ex} className="chip hover:border-sanad-500" onClick={() => ask(ex)}>{ex}</button>
                  ))}
                </div>
              </div>
            ) : messages.map((m, i) => (
              <div key={i} className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                m.role === 'user' ? 'ms-auto bg-sanad-600 text-white' : 'bg-ink-100 text-ink-800'}`}>
                {m.text}
              </div>
            ))}
            {busy ? <p className="tiny-note animate-pulse">{d.ai.thinking}</p> : null}
          </div>
          <div className="flex gap-2 border-t border-ink-100 p-4">
            <input
              className="input flex-1"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') ask(); }}
              placeholder={d.ai.assistantPlaceholder}
              aria-label={d.ai.assistant}
            />
            <button className="btn-primary" onClick={() => ask()} disabled={busy}>{d.ai.ask}</button>
          </div>
        </section>

        {/* Recommendations */}
        <section className="card" aria-label={d.ai.recTitle}>
          <div className="border-b border-ink-100 px-5 py-4">
            <h2 className="font-extrabold text-ink-900">{d.ai.recTitle}</h2>
            <p className="tiny-note">{d.ai.recSub}</p>
          </div>
          <div className="p-4">
            <Field label={d.ai.recFor}>
              <select className="select" value={selectedCustomer} onChange={(e) => setSelectedCustomer(e.target.value)}>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            {recBusy ? <TableSkeleton rows={3} cols={3} />
             : !recs || recs.length === 0 ? <EmptyState title={d.ai.noRec} />
             : (
              <ul className="mt-2 space-y-2">
                {recs.map((r) => (
                  <li key={r.productId} className="flex items-center justify-between rounded-lg border border-ink-100 px-3 py-2.5">
                    <div>
                      <p className="text-sm font-bold">{locale === 'en' ? r.nameEn : r.nameAr}</p>
                      <p className="tiny-note num">{money(r.price, locale, meta.tenant?.currency)}</p>
                    </div>
                    <Badge tone={r.reason === 'CO_PURCHASE' ? 'green' : 'blue'}>
                      {r.reason === 'CO_PURCHASE' ? (locale === 'en' ? 'co-purchase' : 'شراء مشترك') : (locale === 'en' ? 'best seller' : 'الأكثر مبيعًا')}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <p className="tiny-note mt-3">{d.ai.disclaimer}</p>
          </div>
        </section>
      </div>
    </div>
  );
}

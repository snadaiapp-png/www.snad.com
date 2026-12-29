import { notFound } from 'next/navigation';
import { prisma, bindScope, withRequestScope, scopedClient, unscopedClient } from '@/lib/db';
import { sanitizeRichText } from '@/lib/rich-text';
import PrintButton from '@/components/modules/commerce/print-button';
import { transitionQuote } from '@/lib/commerce/quote-engine';
import { getSiteSettings } from '@/lib/site-settings';

export const dynamic = 'force-dynamic';

/**
 * Printable quotation (§25) — public view ONLY via shareToken, for quotes in
 * SENT/VIEWED/ACCEPTED state. The customer can never alter the approved
 * document (server-rendered, read-only). First view flips SENT → VIEWED.
 */
async function PrintableQuotePage_impl({
  params, searchParams,
}: { params: Promise<{ number: string }>; searchParams: Promise<{ token?: string }> }) {
  const { number } = await params;
  const { token } = await searchParams;
  if (!token) notFound();

  // ORDER 16D — public share-token view: the SECURITY DEFINER reference
  // lookup enforces the token/status gate, then the request scope is bound to
  // the quotation's tenant for all subsequent reads.
  const refRows = await unscopedClient.$queryRaw<{ payload: { id: string; tenantId: string } | null }[]>`
    SELECT sanad_store_quotation_ref(${number}::text, ${token}::text) AS payload`;
  const ref = refRows[0]?.payload ?? null;
  if (!ref) notFound();
  const db = scopedClient(ref.tenantId);

  const quote = await db.quotation.findFirst({
    where: { quoteNo: number, shareToken: token, status: { in: ['SENT', 'VIEWED', 'ACCEPTED'] } },
    orderBy: { version: 'desc' },
    include: { items: { include: { product: { select: { slug: true } } } }, tenant: true },
  });
  if (!quote) notFound();

  if (quote.status === 'SENT') await transitionQuote(quote.tenantId, quote.id, 'VIEWED', db);

  const contact = await getSiteSettings();
  const fmt = (v: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

  return (
    <div className="min-h-screen bg-ink-100 py-6 print:bg-white" dir="rtl">
      <style>{`@media print { .no-print { display: none !important; } .print-doc { box-shadow: none !important; margin: 0 !important; max-width: 100% !important; } body { background: #fff; } }`}</style>
      <div className="mx-auto mb-4 flex max-w-[820px] items-center justify-between px-4 no-print">
        <p className="tiny-note">{quote.quoteNo} · V{quote.version}</p>
        <PrintButton />
      </div>
      <article className="print-doc mx-auto max-w-[820px] rounded-xl bg-white p-8 shadow print:rounded-none print:p-0">
        <header className="flex items-start justify-between border-b-2 border-sanad-600 pb-4">
          <div>
            <h1 className="text-2xl font-black text-sanad-700">سند — SNAD</h1>
            <p className="tiny-note mt-1">{contact['contact.companyName'] ?? 'SNAD'}</p>
            <p className="tiny-note" dir="ltr">{contact['contact.email'] ?? 'snad.ai.app@gmail.com'}</p>
            {contact['contact.phone'] && <p className="tiny-note" dir="ltr">{contact['contact.phone']}</p>}
            <p className="tiny-note">{contact['contact.city'] ?? ''} {contact['contact.country'] ?? ''}</p>
          </div>
          <div className="text-end">
            <h2 className="text-xl font-black text-ink-900">عرض سعر</h2>
            <p className="num mt-1 text-lg font-black text-sanad-700" dir="ltr">{quote.quoteNo} — V{quote.version}</p>
            <p className="tiny-note">التاريخ: {quote.createdAt.toLocaleDateString('ar-SA-u-nu-latn')}</p>
            {quote.validUntil && <p className="tiny-note">صالح حتى: {quote.validUntil.toLocaleDateString('ar-SA-u-nu-latn')}</p>}
            <p className="mt-1 inline-block rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-black text-green-800">{quote.status}</p>
          </div>
        </header>

        <section className="mt-4 grid grid-cols-2 gap-4 text-sm">
          <div>
            <h3 className="text-xs font-black text-ink-400">بيانات العميل</h3>
            <p className="mt-1 font-black">{quote.customerName}</p>
            {quote.company && <p className="tiny-note">{quote.company}</p>}
            {quote.email && <p className="tiny-note" dir="ltr">{quote.email}</p>}
            {quote.phone && <p className="tiny-note" dir="ltr">{quote.phone}</p>}
            {quote.city && <p className="tiny-note">{quote.city}{quote.country ? ` / ${quote.country}` : ''}</p>}
          </div>
          <div className="text-end">
            <h3 className="text-xs font-black text-ink-400">معلومات العرض</h3>
            <p className="tiny-note mt-1">العملة: ريال سعودي (SAR)</p>
            <p className="tiny-note">المصدر: {quote.source === 'STORE' ? 'المتجر' : quote.source === 'CART' ? 'السلة' : 'إدارة المبيعات'}</p>
            {quote.viewedAt && <p className="tiny-note">أول عرض للعميل: {quote.viewedAt.toLocaleDateString('ar-SA-u-nu-latn')}</p>}
          </div>
        </section>

        <table className="mt-5 w-full border-collapse text-sm">
          <thead>
            <tr className="bg-ink-50 text-start">
              <th className="border border-ink-200 p-2 text-start">#</th>
              <th className="border border-ink-200 p-2 text-start">المنتج</th>
              <th className="border border-ink-200 p-2 text-center">الكمية</th>
              <th className="border border-ink-200 p-2 text-center">سعر الوحدة</th>
              <th className="border border-ink-200 p-2 text-center">الخصم</th>
              <th className="border border-ink-200 p-2 text-center">التدريب</th>
              <th className="border border-ink-200 p-2 text-end">الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((it, i) => (
              <tr key={it.id}>
                <td className="num border border-ink-200 p-2">{i + 1}</td>
                <td className="border border-ink-200 p-2">
                  <span className="font-bold">{it.nameAr ?? it.product?.slug}</span>
                  <span className="block tiny-note" dir="ltr">{it.sku}</span>
                </td>
                <td className="num border border-ink-200 p-2 text-center">{it.qty}</td>
                <td className="num border border-ink-200 p-2 text-center">{fmt(it.unitPrice)}</td>
                <td className="num border border-ink-200 p-2 text-center">{it.discount > 0 ? `−${fmt(it.discount * it.qty)}` : '—'}</td>
                <td className="border border-ink-200 p-2 text-center tiny-note">{it.trainingName ?? '—'}{it.trainingPrice > 0 ? ` (${fmt(it.trainingPrice)})` : ''}</td>
                <td className="num border border-ink-200 p-2 text-end font-black">{fmt(it.unitPrice * it.qty - it.discount * it.qty + it.trainingPrice * it.qty)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={6} className="p-2 text-end tiny-note">المجموع قبل الضريبة والخصم</td><td className="num p-2 text-end">{fmt(quote.subtotal)}</td></tr>
            {quote.discount > 0 && <tr><td colSpan={6} className="p-2 text-end tiny-note text-green-700">الخصم{quote.couponCode ? ` (${quote.couponCode})` : ''}</td><td className="num p-2 text-end text-green-700">−{fmt(quote.discount)}</td></tr>}
            {quote.shippingCost > 0 && <tr><td colSpan={6} className="p-2 text-end tiny-note">الشحن</td><td className="num p-2 text-end">{fmt(quote.shippingCost)}</td></tr>}
            {quote.trainingCost > 0 && <tr><td colSpan={6} className="p-2 text-end tiny-note">التدريب</td><td className="num p-2 text-end">{fmt(quote.trainingCost)}</td></tr>}
            <tr><td colSpan={6} className="p-2 text-end font-bold">ضريبة القيمة المضافة (١٥٪)</td><td className="num p-2 text-end">{fmt(quote.tax)}</td></tr>
            <tr className="bg-sanad-50"><td colSpan={6} className="p-2 text-end text-base font-black">الإجمالي النهائي</td><td className="num p-2 text-end text-base font-black text-sanad-700">{fmt(quote.total)} ر.س</td></tr>
          </tfoot>
        </table>

        {(quote.notes || quote.termsAr) && (
          <section className="mt-5 rounded-lg bg-ink-50 p-4 text-sm">
            {quote.notes && <><h3 className="text-xs font-black text-ink-400">ملاحظات العميل</h3><p className="mt-1">{quote.notes}</p></>}
            {quote.termsAr && <div className="mt-2" dangerouslySetInnerHTML={{ __html: sanitizeRichText(quote.termsAr) }} />}
          </section>
        )}

        <footer className="mt-6 border-t border-ink-100 pt-3 text-center">
          <p className="tiny-note">{contact['contact.workingHours'] ?? ''}</p>
          <p className="tiny-note mt-1">هذا العرض صادر إلكترونيًا من منصة سند — النسخة المعتمدة هي {quote.quoteNo} V{quote.version} ولا يجوز تعديلها من طرف العميل.</p>
          <p className="tiny-note">Print / Save as PDF عبر زر الطباعة أعلاه.</p>
        </footer>
      </article>
    </div>
  );
}

export default function PrintableQuotePage(...args: Parameters<typeof PrintableQuotePage_impl>) {
  return withRequestScope(() => PrintableQuotePage_impl(...args));
}

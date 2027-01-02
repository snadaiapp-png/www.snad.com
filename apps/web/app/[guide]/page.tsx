import { getSettingsGroup } from '@/lib/site-settings';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale } from '@/lib/locale-server';
import { getPublishedPlans } from '@/lib/pricing';
import ContactForm from '@/components/modules/contact-form';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';

const pages = [
  ['pricing', 'الباقات والأسعار', 'Plans and pricing'],
  ['solutions', 'الحلول حسب النشاط', 'Industry solutions'],
  ['ai-employees', 'الموظفون الرقميون', 'AI assistants'],
  ['max-deals', 'العروض القصوى', 'MAX Deals'],
  ['faq', 'الأسئلة الشائعة', 'Frequently asked questions'],
  ['contact', 'تواصل معنا', 'Contact us'],
] as const;
type Props = { params: Promise<{ guide: string }> };

async function readPage({ params }: Props) {
  const { guide } = await params;
  const page = pages.find(([slug]) => slug === guide);
  if (!page) notFound();
  const locale = await getLocale();
  const ar = locale === 'ar';
  return { guide, locale, ar, title: ar ? page[1] : page[2] };
}

export async function generateMetadata(props: Props) {
  const { guide, title } = await readPage(props);
  return { title, alternates: { canonical: '/' + guide } };
}

export default async function Guide(props: Props) {
  const { guide, locale, ar, title } = await readPage(props);
  const t = (a: string, e: string) => ar ? a : e;
  const result = guide === 'pricing' ? await getPublishedPlans() : null;
  const contact: Record<string, string> = guide === 'contact' ? await getSettingsGroup('contact') : {};
  const email = contact['contact.email'];
  const privacy = contact['contact.privacyEmail'] || email;
  const wa = contact['contact.whatsapp']?.replace(/^\+/, '');
  const plans = result?.source === 'DB' ? result.plans : [];
  const faq = [
    [t('كيف أطلب عرض سعر؟', 'How do I request a quote?'),
     t('افتح المتجر واختر المنتج، ثم اضغط «اطلب عرض سعر». اذكر الكمية واحتياجك واحتفظ برقم الطلب عند ظهوره.', 'Choose a product in the store, select Request quote, describe your needs and quantity, and save the request number when shown.')],
    [t('هل أدفع عند طلب العرض؟', 'Will I be charged for requesting a quote?'),
     t('طلب العرض لا يتطلب دفعًا. راجع نطاق الخدمة والسعر والضريبة ومدة العرض قبل اتخاذ قرار الشراء.', 'No payment is required. Check the scope, price, tax and validity period before deciding.')],
    [t('كيف أتابع طلبي؟', 'How do I follow up?'),
     t('اكتب رقم طلبك في موضوع رسالة التواصل. لا ترفق كلمات مرور أو بيانات دفع.', 'Include your reference in the contact subject. Leave out passwords and payment details.')],
    [t('كيف أعدّل طلب العرض أو ألغيه؟', 'How can I change or cancel a quote request?'),
     t('أرسل رقم الطلب والتعديل المطلوب عبر صفحة التواصل. طلب العرض لا ينشئ شراءً ولا يخصم أي مبلغ.', 'Send the reference and your requested change through Contact us. Requesting a quote does not place an order or charge you.')],
  ];
  const needs = [
    ['تخطيط موارد المنشأة', 'ERP'], ['إدارة العملاء', 'CRM'],
    ['نقاط البيع', 'Point of sale'], ['المحاسبة', 'Accounting'],
    ['المخزون', 'Inventory'], ['التسويق', 'Marketing'],
    ['واتساب للأعمال', 'Business messaging'], ['الموظفون الرقميون', 'AI assistants'],
    ['استخراج البيانات', 'Data extraction'], ['تحليل البيانات', 'Data analysis'],
    ['التجارة الإلكترونية', 'E-commerce'], ['المشتريات', 'Procurement'],
    ['الأتمتة', 'Automation'], ['التكاملات', 'Integrations'],
    ['الاستشارات', 'Consulting'], ['الدعم الفني', 'Technical support'],
  ];
  const cards = guide === 'solutions' ? [
    [t('التجزئة', 'Retail'), t('حدّد عدد الفروع ونقاط البيع وكيف تتابع المخزون بين الفروع.', 'Specify your branches, checkout stations and how you track stock across locations.')],
    [t('المطاعم والمقاهي', 'Restaurants and cafés'), t('اذكر قنوات استقبال الطلبات وطريقة تمريرها للمطبخ وأوقات الذروة.', 'Describe your order channels, kitchen handoff and peak hours.')],
    [t('الخدمات والمقاولات', 'Services and contracting'), t('وضّح كيف تسعّر الأعمال ومن يراجع العرض ومتى تحتاج إلى متابعة العميل.', 'Describe how you estimate jobs, approve quotes and follow up with customers.')],
  ] : [
    [t('مساعد المبيعات', 'Sales assistant'), t('هل تحتاج إلى تلخيص استفسار أو إعداد مسودة عرض يراجعها موظف المبيعات؟', 'Do you need inquiry summaries or draft quotes for a salesperson to review?')],
    [t('مساعد الدعم', 'Support assistant'), t('حدّد أنواع التذاكر المتكررة والحالات التي يجب أن تنتقل إلى موظف.', 'Identify frequent ticket types and cases that must go to a person.')],
    [t('مساعد التقارير', 'Reporting assistant'), t('حدّد مصادر البيانات والمؤشرات ودورية التقرير دون إرسال ملفات عملائك.', 'List data sources, metrics and reporting frequency without sending customer files.')],
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-ink-900">
      <header className="bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5">
          <Link href="/" className="text-xl font-black text-sanad-700">{t('سند', 'SNAD')}</Link>
          <Link href="/store" className="btn-primary btn-sm">{t('زيارة المتجر', 'Visit store')}</Link>
          <LocaleSwitcherClient locale={locale} className="chip" />
        </div>
        <nav aria-label={t('دليل سند', 'SNAD guide')} className="mx-auto flex max-w-6xl flex-wrap gap-x-5 px-4 pb-4">
          {pages.map(([slug, a, e]) => (
            <Link key={slug} href={'/' + slug} aria-current={slug === guide ? 'page' : undefined}
              className="py-2 text-sm font-bold hover:underline aria-[current=page]:text-sanad-700 aria-[current=page]:underline">
              {t(a, e)}
            </Link>
          ))}
        </nav>
      </header>
      <main>
        <div className="bg-ink-900 text-white">
          <h1 className="mx-auto max-w-6xl px-4 py-12 text-3xl font-black md:text-5xl">{title}</h1>
        </div>
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-10 leading-8">
          {guide === 'contact' && (
            <div className="mx-auto max-w-2xl rounded-2xl bg-white p-6 shadow-sm">
              <p className="mb-5">{t('اذكر ما تحتاجه ورقم طلبك إن وجد. لا ترسل كلمات مرور أو بيانات بنكية.', 'Describe your request and include a reference if available. Do not send passwords or banking details.')}</p>
              <address className="mb-5 flex flex-wrap gap-4 not-italic">
                <span>{[contact['contact.companyName'], contact['contact.address']].filter(Boolean).join(' · ')}</span>
                <a className="underline" href={`mailto:${email}`}><bdi>{email}</bdi></a>
                <a className="underline" href={`mailto:${privacy}`}>{t('طلبات الخصوصية', 'Privacy inquiries')}</a>
                {wa && wa !== '966500000000' && /^[1-9][0-9]{7,14}$/.test(wa) && (
                  <a className="underline" href={`https://wa.me/${wa}`}>{t('واتساب سند', 'SNAD on WhatsApp')} <bdi dir="ltr">+{wa}</bdi></a>
                )}
              </address>
              <ContactForm rtl={ar} />
            </div>
          )}
          {guide === 'faq' && faq.map(([q, a]) => (
            <details key={q} className="rounded-xl border bg-white p-5">
              <summary className="cursor-pointer font-bold">{q}</summary>
              <p className="mt-3">{a}</p>
            </details>
          ))}
          {guide === 'pricing' && <>
            <p>{plans.length ? t('قارن المزايا واطلب عرضًا يوضح الضريبة والإجمالي قبل الاشتراك.', 'Compare features and request a quote showing tax and the total before subscribing.') : t('تواصل معنا لطلب تسعير يناسب نشاطك.', 'Contact us for pricing tailored to your business.')}</p>
            <div className="grid gap-5 md:grid-cols-3">
              {plans.map(p => (
                <article key={p.key} className="rounded-2xl border bg-white p-6">
                  <h2 className="text-xl font-bold">{t(p.nameAr, p.nameEn)}</h2>
                  <p className="my-4 text-xl font-black text-sanad-700">
                    <bdi>{p.finalPrice.toLocaleString(locale)} {p.currency}</bdi>
                    {' / '}{p.period === 'MONTHLY' ? t('شهر', 'month') : ['YEARLY', 'ANNUAL'].includes(p.period) ? t('سنة', 'year') : p.period}
                  </p>
                  <p className="mb-3">{t('السعر الأساسي قبل ضريبة القيمة المضافة. اطلب الإجمالي قبل الاتفاق.', 'Base price excluding VAT. Request the total before agreeing.')}</p>
                  <ul className="list-inside list-disc">{(ar ? p.featuresAr : p.featuresEn).map(f => <li key={f}>{f}</li>)}</ul>
                </article>
              ))}
            </div>
          </>}
          {(guide === 'solutions' || guide === 'ai-employees') && <>
            <p>{t('استخدم هذه الأسئلة لتجهيز طلبك. نحتاج إلى مراجعة المتطلبات لتحديد ما يمكن توفيره.', 'Use these prompts to prepare an inquiry. Availability depends on a review of your requirements.')}</p>
            <div className="grid gap-5 md:grid-cols-3">
              {cards.map(([heading, body]) => (
                <article key={heading} className="rounded-2xl border bg-white p-6">
                  <h2 className="mb-3 text-xl font-bold">{heading}</h2><p>{body}</p>
                </article>
              ))}
            </div>
          </>}
          {guide === 'solutions' && (
            <section className="rounded-2xl border bg-white p-6">
              <h2 className="text-xl font-bold">{t('ما الذي تحتاجه في نشاطك؟', 'What does your business need?')}</h2>
              <p>{t('اذكر المجالات المطلوبة في رسالتك لنراجع مدى توفرها.', 'Include the areas you need in your inquiry so we can check availability.')}</p>
              <ul className="mt-4 grid list-inside list-disc gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {needs.map(([a, e]) => <li key={e}>{t(a, e)}</li>)}
              </ul>
            </section>
          )}
          {guide === 'max-deals' && <p>{t('لطلب عرض مجمّع، حدّد المنتجات والكميات ومدة الاشتراك المطلوبة. اسأل عن التوفر والسعر النهائي وتاريخ انتهاء العرض.', 'For a bundle quote, list the products, quantities and subscription term. Ask for availability, the total and the expiry date.')}</p>}
          {guide !== 'contact' && <Link href="/contact" className="btn-primary">{t('أرسل استفسارك', 'Send an inquiry')}</Link>}
        </div>
      </main>
    </div>
  );
}

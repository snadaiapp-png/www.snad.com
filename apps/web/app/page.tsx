import { cookies } from 'next/headers';
import { CatalogProvider, Finder, Shelf } from '@/components/finder';
import { decode, key, sections } from '@/lib/experience';
import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getDict } from '@/lib/locale-server';
import { getSiteSettings, getBrandingAssets } from '@/lib/site-settings';
import { getPublishedPlans } from '@/lib/pricing';
import { prisma } from '@/lib/db';
import LocaleSwitcherClient from '@/components/ui/locale-switcher';
import BrandLogo from '@/components/ui/brand-logo';
import ContactForm from '@/components/modules/contact-form';
import { num } from '@/lib/format';
import { JsonLd, organizationLd, webSiteLd } from '@/components/seo/json-ld';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

// V4.1 §3 — canonical URL for the landing page
export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

const SOCIAL_ICONS: Record<string, string> = {
  instagram: 'M16 3H8a5 5 0 00-5 5v8a5 5 0 005 5h8a5 5 0 005-5V8a5 5 0 00-5-5zm-4 5.5A3.5 3.5 0 1112 15.5 3.5 3.5 0 0112 8.5zM17.2 6.8a.9.9 0 11-.9-.9.9.9 0 01.9.9z',
  x: 'M4 4l7.1 9.3L4.4 20h2.5l5.4-5.4 4 5.4H20l-7.4-9.8L18.9 4h-2.5l-4.7 4.9L8 4z',
  tiktok: 'M14 3v10.6a3.4 3.4 0 11-2.4-3.2V7.6A6.4 6.4 0 1018 14V8.6A6.3 6.3 0 0021.4 10V7.2A4.4 4.4 0 0117 3z',
  linkedin: 'M6.5 8.5H4V20h2.5zM5.2 4a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM20 13.3c0-3-1.6-4.4-3.8-4.4a3.3 3.3 0 00-2.9 1.6V8.5H10.8V20h2.5v-6c0-1.6.8-2.4 2-2.4s1.7.8 1.7 2.4v6H20z',
  youtube: 'M21.6 7.2a2.5 2.5 0 00-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 002.4 7.2 26 26 0 002 12a26 26 0 00.4 4.8 2.5 2.5 0 001.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 001.8-1.8A26 26 0 0022 12a26 26 0 00-.4-4.8zM10 15V9l5.2 3z',
  whatsapp: 'M12 3a9 9 0 00-7.8 13.5L3 21l4.6-1.2A9 9 0 1012 3zm4.5 12.1c-.2.6-1.2 1.1-1.7 1.1a7 7 0 01-3.9-2.3 8.2 8.2 0 01-1.9-3.4 2.6 2.6 0 01.6-2.1 1 1 0 01.8-.3h.6c.2 0 .4 0 .5.4l.8 2c0 .2 0 .3-.1.5l-.6.8a6.4 6.4 0 002.8 2.7l.7-.7c.2-.2.4-.2.5-.1l1.9.9c.2.1.3.2.3.4z',
  snapchat: 'M12 3c3 0 4.6 2 4.6 4.8v1.6c.6.2 1.3-.6 1.9-.3.5.3.2 1-.5 1.4-.5.3-1.4.6-1.5 1 0 .3.7 1.7 2 2.9.5.4 1.1.7.9 1.1-.3.6-2.2.4-2.6 1.2-.2.4-.2 1-.7 1s-1.3-.4-2.1-.4-1.6.6-2 .6-.9-.5-2-.6c-.8 0-1.6.5-2.1.4-.5-.1-.5-.7-.7-1-.4-.9-2.3-.7-2.6-1.2-.2-.4.4-.8.9-1.2 1.3-1.1 2-2.5 2-2.8-.1-.4-1-.8-1.5-1-.7-.5-1-1.2-.5-1.5.6-.3 1.3.5 1.9.3V7.8C7.4 5 9 3 12 3z',
};

// Public landing page — all business data from the database:
// pricing plans (PricingPlan), contact info & branding (SiteSetting), social links (SocialLink).
export default async function LandingPage() {
  const { d, locale } = await getDict();
  const rtl = locale === 'ar';
  const [settings, branding, plansResult, allLinks] = await Promise.all([
    getSiteSettings(),
    getBrandingAssets(),
    getPublishedPlans(),
    prisma.socialLink.findMany({ where: { enabled: true }, orderBy: { position: 'asc' } }),
  ]);
  const socialLinks = allLinks.filter(l => !l.url.includes('966500000000'));
  const plans = plansResult.source === 'DB' ? plansResult.plans : [];

  const orgNameAr = settings['contact.companyName'] || 'سند';
  const orgNameEn = 'SNAD';

  const contact = {
    email: settings['contact.email'] || 'snad.ai.app@gmail.com',
    phone: (settings['contact.phone'] || '').replace(/^.*966500000000.*$/, ''),
    whatsapp: settings['contact.whatsapp'] || '',
    address: [settings['contact.address'], settings['contact.city'], settings['contact.country']].filter(Boolean).join(' — '),
    workingHours: settings['contact.workingHours'] || '',
    companyName: settings['contact.companyName'] || '',
  };

  const cfg=decode(settings[key]);
  const w=rtl?cfg.ar:cfg.en;
  const t=(ar:string,en:string)=>rtl?ar:en;
  const wa=contact.whatsapp.replace(/[^0-9]/g,'');
  const nav=[['/solutions',w[10]],['/ai-employees',w[11]],['/pricing',w[12]],['/contact',w[16]]];
  const quote=t('اطلب عرض سعر','Request a quote');
  return (
    <div className="sn-home" data-font={cfg.font} data-space={cfg.spacing}>
      {/* V4.1 §3 — SEO JSON-LD: Organization + WebSite */}
      <JsonLd
        data={[
          organizationLd({ ar: orgNameAr, en: orgNameEn }, SITE_URL),
          webSiteLd(orgNameAr, SITE_URL),
        ]}
      />

      <a className="sr-only focus:not-sr-only" href="#main">{t('انتقل للمحتوى','Skip to content')}</a>
      <header className="sn-bar">
        <div className="sn-wrap">
          <Link href="/" aria-label={t('سند','SNAD')}><BrandLogo height={40} priority src={branding['branding.logo.main']} /></Link>
          <nav>{nav.map(([href,label])=><Link key={href} href={href}>{label}</Link>)}</nav>
          <div><LocaleSwitcherClient locale={locale as 'ar'|'en'} className="chip" />
            <Link href="/login">{d.auth.goToLogin}</Link>
            <Link className="btn-primary" href="/register">{d.auth.goToRegister}</Link></div>
        </div>
      </header>
      <CatalogProvider slug={(await cookies()).get('sanad_demo_slug')?.value}>
      <main id="main">
        <div className="sn-hero"><div className="sn-wrap">
          <div className="sn-intro">
            <h1><span>{t('سند للتجارة الذكية','SNAD Intelligent Commerce')}</span>{w[0]}</h1>
            <p>{w[1]}</p>
            <div>{cfg.targets.map((href,i)=><Link key={i} className={i?'btn':'btn-primary'} href={href}>{w[2+i]}</Link>)}</div>
            {cfg.image&&<Image unoptimized src={'/api/v1/media/'+cfg.image+'/raw'} alt="" width={460} height={145} className="mt-5 rounded-xl object-cover max-h-36"/>}
          </div>
          <Finder ar={rtl} config={cfg}/>
        </div></div>
        {cfg.order.filter(id=>!cfg.hidden.includes(id)).map(id=>{
          const title=w[8+sections.indexOf(id)];
          if(id==='offers'||id==='store')return <Shelf key={id} ar={rtl} title={title} offers={id==='offers'}/>;
          if(id==='pricing'&&!plans.length)return null;
          const guide=id==='ai'?'/ai-employees':'/solutions';
          return <section className="sn-section" key={id} id={id}>
            <h2>{title}</h2>
            {(id==='solutions'||id==='ai')&&<div className="sn-grid" id={id==='solutions'?'modules':undefined}>
              {(id==='ai'?[
                [t('المبيعات','Sales'),t('رتّب استفسارات العملاء وحدّد من يحتاج متابعة.','Sort enquiries and see who needs a follow-up.')],
                [t('خدمة العملاء','Customer service'),t('جهّز ردودًا للأسئلة المتكررة.','Draft replies to common questions.')],
                [t('التقارير','Reports'),t('لخّص حركة المبيعات لفريقك.','Summarise sales for your team.')]
              ]:[
                [t('التجزئة','Retail'),t('تابع المبيعات والمخزون بين الفروع.','Track sales and stock across locations.')],
                [t('المطاعم','Restaurants'),t('اربط الطلبات بحركة الأصناف.','Connect orders to ingredient usage.')],
                [t('الخدمات','Services'),t('نظّم عروض الأسعار ومواعيد المتابعة.','Organise quotes and follow-ups.')]
              ]).map(([name,desc])=><article key={name} className="sn-tile"><h3>{name}</h3><p>{desc}</p><Link href={guide}>{t('استكشف الخيارات','Explore options')}</Link></article>)}
            </div>}
            {id==='pricing'&&<div className="sn-grid">{plans.map(p=><article key={p.key} className="sn-tile" data-featured={p.featured}>
              <h3>{t(p.nameAr,p.nameEn)}</h3>
              <p><strong className="text-3xl">{num(p.finalPrice,locale)}</strong> <bdi>{p.currency}</bdi> / {p.period==='MONTHLY'?d.landing.perMonth:['ANNUAL','YEARLY'].includes(p.period)?t('سنة','year'):p.period}</p>
              <small>{t('السعر لا يشمل ضريبة القيمة المضافة','Price excludes VAT')}</small>
              <ul>{(rtl?p.featuresAr:p.featuresEn).map(f=><li key={f}>{f}</li>)}</ul>
              <Link href="/contact">{quote}</Link></article>)}</div>}
            {(id==='flow'||id==='why')&&<ol className="sn-grid">{(id==='flow'?
              [t('حدّد احتياجك','Tell us your goal'),t('قارن الحلول','Compare options'),quote]:
              [t('توصيات بحسب إجاباتك','Suggestions based on your answers'),t('مقارنة في مكان واحد','Side-by-side comparison'),t('طلب عرض بدون دفع','No payment to request a quote')]
            ).map((line,i)=><li className="sn-tile" key={line}><small>0{i+1}</small><h3>{line}</h3></li>)}</ol>}
            {id==='faq'&&<>
              <details><summary>{t('كيف أختار الحل المناسب؟','How do I choose?')}</summary><p>{t('جاوب على أربعة أسئلة وشوف الخيارات المناسبة لنشاطك.','Answer four questions to explore suitable options.')}</p><a href="#finder" className="link">{w[4]}</a></details>
              <details><summary>{t('هل أدفع عند طلب العرض؟','Do I pay when requesting a quote?')}</summary><p>{t('لا، ترسل طلبك وتحصل على رقم للمتابعة.','No. Submit your request and keep your reference number.')}</p></details>
              <Link className="link" href="/faq">{t('كل الأسئلة','All FAQs')}</Link></>}
            {id==='contact'&&<div className="grid gap-6 md:grid-cols-2"><div>
              <a dir="ltr" className="link block" href={'mailto:'+contact.email}>{contact.email}</a>
              {contact.phone&&<a dir="ltr" className="link block" href={'tel:'+contact.phone}>{contact.phone}</a>}
              {contact.address&&<p>{contact.address}</p>}{contact.workingHours&&<p>{contact.workingHours}</p>}
              {/^[1-9][0-9]{7,14}$/.test(wa)&&wa!=='966500000000'&&<a className="btn-primary mt-5" href={'https://wa.me/'+wa}>{t('كلّمنا على واتساب','Chat on WhatsApp')}</a>}
            </div><ContactForm rtl={rtl}/></div>}
          </section>;
        })}
      </main>
      </CatalogProvider>
      <nav className="sn-mobile" aria-label={t('اختصارات','Shortcuts')}>
        <a href="#main">{t('الرئيسية','Home')}</a><Link href="/store">{t('المتجر','Store')}</Link>
        <a href="#finder">{t('ساعدني أختار','Guide me')}</a><Link href="/contact">{t('تواصل','Contact')}</Link>
      </nav>
      <nav aria-label={rtl ? 'دليل سند' : 'SNAD guide'} className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-6 px-4 pb-8">
        {[
          ['/pricing', 'الباقات والأسعار', 'Plans and pricing'],
          ['/solutions', 'الحلول حسب النشاط', 'Industry solutions'],
          ['/ai-employees', 'الموظفون الرقميون', 'AI assistants'],
          ['/max-deals', 'العروض القصوى', 'MAX Deals'],
          ['/faq', 'الأسئلة الشائعة', 'FAQ'],
          ['/contact', 'تواصل معنا', 'Contact us'],
        ].map(([href, ar, en]) => (
          <Link key={href} href={href} className="py-3 font-bold text-sanad-700 hover:underline">{rtl ? ar : en}</Link>
        ))}
      </nav>
      <footer className="border-t border-ink-100 bg-white py-8">
        <div className="mx-auto max-w-6xl px-4 text-center">
          <div className="flex justify-center"><BrandLogo height={44} src={branding['branding.logo.main']} /></div>
          <p className="mt-3 text-sm font-black text-ink-900">{d.common.appName} — {d.common.appNameLatin}</p>
          <a href={`mailto:${contact.email}`} className="mt-1 inline-block text-xs font-bold text-sanad-600" dir="ltr">{contact.email}</a>
          {contact.companyName ? <p className="mt-2 text-xs font-bold text-ink-700">{contact.companyName}</p> : null}
          {/* Social links — managed in Admin → Social Media */}
          {socialLinks.length > 0 ? (
            <div className="mt-4 flex justify-center gap-3">
              {socialLinks.map((l) => (
                <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" aria-label={l.label ?? l.platform}
                   className="flex h-10 w-10 items-center justify-center rounded-full border border-ink-100 text-ink-700 transition hover:border-sanad-400 hover:text-sanad-600"
                   title={l.label ?? l.platform}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d={SOCIAL_ICONS[l.platform] ?? SOCIAL_ICONS.x} />
                  </svg>
                </a>
              ))}
            </div>
          ) : null}
          <p className="tiny-note mt-3">© {new Date().getFullYear()} {d.landing.footerRights}</p>
          <p className="tiny-note mt-1">{d.landing.footerDemo}</p>
        </div>
      </footer>
    </div>
  );
}

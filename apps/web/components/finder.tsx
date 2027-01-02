'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/client/api';
import { needs, type Experience } from '@/lib/experience';
import type { ProductCard } from './modules/storefront';

const icons = [
  'M3 18l6-7 4 4 8-10m-7 0h7v7','M4 5h15v14H4zM4 9h16v6h-6V9m2 3h1','M5 2h14v20H5zM8 6h8M8 11h2m4 0h2M8 16h2m4 0h2',
  'M2 7l10-5 10 5v10l-10 5-10-5zM2 7l10 5 10-5M12 12v10M7 5l10 5','M3 21v-2c0-7 13-7 13 0v2M9.5 4a4 4 0 1 0 .01 8 4 4 0 0 0 0-8M16 5q6 3 0 7m2 3q4 1 3 6',
  'M3 10l2-6h14l2 6q-3 4-6 0-3 4-6 0-3 4-6 0M5 13v7h14v-7m-9 7v-5h4v5','M11 3q0 8 8 9-8 1-8 9-1-8-9-9 8-1 9-9M19 2v6m-3-3h6','M3 4h18v13H9l-6 4zM7 9h10M7 13h6'
];
const industries = [['متجر','Retail','تجزئة|متجر|retail|pos'],['مطعم','Restaurant','مطعم|restaurant|pos'],['خدمات','Services','خدمات|service|crm'],['مستودع','Warehouse','مخزون|stock|inventory'],['نشاط آخر','Other','']];
const scale = [['فرع واحد','One','بداية|basic|starter'],['٢ إلى ٥ فروع','2–5','فروع|branch|pro '],['أكثر من ٥','6+','مؤسس|enterprise|branch']];
const priorities = [['توفير الوقت','Save time','أتمتة|automation|ذكي'],['ضبط التكلفة','Keep costs down','محاسب|تكلفة|account'],['متابعة الأداء','Track performance','تقارير|تحليل|report|analytics']];
const stock = [['الجرد','Stock counts','جرد|inventory'],['نفاد المنتجات','Stockouts','تنبيه|stock|alert'],['متابعة الفروع','Branch visibility','فروع|branch']];
const eligible = (p:ProductCard)=> !['OUT_OF_STOCK','DISCONTINUED'].includes(p.availability);
export function useCatalog(slug='snad-demo'){
  const [items,setItems]=useState<ProductCard[]>([]);
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading');
  const [revision,bump]=useState(0);
  useEffect(()=>{
    const c=new AbortController();
    async function fetchAll(){
      try {
        const all:ProductCard[]=[];
        for(let page=1;page<=10;page++){
          const r=await apiFetch<{products?:ProductCard[];pages:number;storeClosed?:boolean}>('/api/v1/store/catalog?slug='+encodeURIComponent(slug)+'&pageSize=48&page='+page,{signal:c.signal,cache:'no-store'});
          if(r.storeClosed) break;
          if(!r.products) throw Error();
          all.push(...r.products.filter(eligible));
          if(page>=r.pages) break;
        }
        if(!c.signal.aborted){setItems(all);setState('ready');}
      } catch {if(!c.signal.aborted){setItems([]);setState('error');}}
    }
    void fetchAll();
    return ()=>c.abort();
  },[revision,slug]);
  return {items,state,retry:()=>{setState('loading');bump(i=>i+1);}};
}
const Catalog=createContext<ReturnType<typeof useCatalog>|null>(null);
export function CatalogProvider({children,slug}:{slug?:string;children:React.ReactNode}){
  return <Catalog.Provider value={useCatalog(slug)}>{children}</Catalog.Provider>;
}
type Props = {ar:boolean; config:Experience};
function rank(items:ProductCard[],answers:number[],pin:string){
  const [goal,industry,size,focus]=answers;
  const criteria=[needs[goal],industries[industry],scale[size],(goal===3?stock:priorities)[focus]];
  return items.map(p=>{
    const text=[p.nameAr,p.nameEn,p.shortDescAr,p.shortDescEn,p.categoryNameAr,p.categoryNameEn].join(' ').toLowerCase();
    const hits=criteria.map(row=>!!row?.[2] && row[2].split('|').some(term=>text.includes(term)));
    const fixed=pin===p.slug;
    return {p,reason:criteria.filter((_,i)=>hits[i]),score:fixed?20:hits[0]?8+Number(hits[1])*3+Number(hits[2])+Number(hits[3])*2:0};
  }).filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,3);
}
export function Finder({ar,config}:Props){
  const {items,state,retry}=useContext(Catalog)!;
  const [answers,set]=useState<number[]>([]);
  const heading=useRef<HTMLHeadingElement>(null);
  const step=answers.length;
  const rows=[needs,industries,scale,answers[0]===3?stock:priorities];
  const lang=ar?0:1;
  const words=ar?config.ar:config.en;
  const matches=step===4?rank(items,answers,config.products[answers[0]]):[];
  const change=(next:number[])=>{set(next);heading.current?.focus({preventScroll:true});};
  return <section className="sn-finder" id="finder" aria-labelledby="question">
    <div className="sn-progress"><span>{ar?'جرّب سند':'Try SNAD'}</span><span>{step===4?(ar?'النتيجة':'Results'):<bdi>{step+1} / 4</bdi>}</span></div>
    <div className="sn-track" aria-hidden>{rows.map((_,i)=><i key={i} data-on={i<=step}/>)}</div>
    <h2 id="question" ref={heading} tabIndex={-1} aria-live="polite">{step<4?words[4+step]:ar?'خيارات تناسبك':'Your shortlist'}</h2>
    {step>0 && <p className="sn-summary">{answers.map((v,i)=>rows[i][v][lang]).join(' · ')}</p>}
    {step<4?<div className="sn-options" key={step}>{rows[step].map((item,i)=>
      <button type="button" key={item[1]} onClick={()=>change([...answers,i])}>
        {step===0&&<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={icons[i]}/></svg>}
        {item[lang]}</button>)}</div>:
      <div aria-live="polite" className="sn-result">
        {state==='loading'?<p>{ar?'نراجع المنتجات…':'Checking products…'}</p>:state==='error'?<button onClick={retry}>{ar?'تعذر التحميل. أعد المحاولة':'Could not load. Retry'}</button>:!matches.length?
          <p>{ar?'ما لقينا تطابقًا واضحًا. خلّنا نساعدك.':'No close matches. Tell us about your needs.'}</p>:
          matches.map(({p,reason})=><article key={p.id}><Link href={'/store/'+encodeURIComponent(p.slug)}>{ar?p.nameAr:p.nameEn}</Link>
          <small>{p.slug===config.products[answers[0]]?(ar?'اختيار فريق سند':'SNAD pick'):reason.map(r=>r[lang]).join(' · ')}</small>
          <Link className="link" href={'/store/'+encodeURIComponent(p.slug)+'#quote'}>{ar?'اطلب عرض سعر':'Request a quote'}</Link></article>)}
        <Link className="btn-primary" href={matches.length?'/store':'/contact'}>{matches.length?(ar?'قارن في المتجر':'Compare in store'):(ar?'تواصل معنا':'Contact us')}</Link>
      </div>}
    <div className="sn-finder-foot">{step>0?<><button onClick={()=>change(answers.slice(0,-1))}>{ar?'رجوع':'Back'}</button><button onClick={()=>change([])}>{ar?'من البداية':'Start over'}</button></>:<>{ar?'٤ أسئلة قصيرة · بدون تسجيل':'4 quick questions · No signup'}<Link href="/contact">{ar?'اسألنا':'Ask us'}</Link></>}</div>
  </section>;
}
export function Shelf({ar,offers=false,title}:{ar:boolean;offers?:boolean;title:string}){
  const {state,items,retry}=useContext(Catalog)!;
  const cards=items.filter(p=>!offers||p.savings>0&&!!p.offerNameAr).slice(0,3);
  if(!cards.length&&(offers||state==="ready"))return null;
  return <section className="sn-section" id={offers?'offers':'store'}><h2>{title}</h2>
    {state==='loading'?<p role="status">{ar?'نجهز لك المنتجات…':'Loading products…'}</p>:state==='error'?<button className="link" onClick={retry}>{ar?'إعادة التحميل':'Retry'}</button>:null}
    <div className="sn-grid">{cards.map(p=><Link className="sn-tile" key={p.id} href={'/store/'+encodeURIComponent(p.slug)}>
      <small>{offers?(ar?p.offerNameAr:p.offerNameEn):(ar?p.categoryNameAr:p.categoryNameEn)}</small>
      <h3>{ar?p.nameAr:p.nameEn}</h3><p>{ar?p.shortDescAr:p.shortDescEn}</p>
      <span>{ar?'شوف التفاصيل':'View details'} {ar?'←':'→'}</span>
    </Link>)}</div>
    <Link className="link inline-block mt-5" href="/store">{ar?'كل المنتجات':'All products'}</Link></section>;
}

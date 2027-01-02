'use client';

import { useState } from 'react';
import Image from 'next/image';
import type { Dict } from '@/lib/i18n';
import MediaPicker from '@/components/admin/media-picker';
import { defaults, decode, needs, sections, links, type Experience } from '@/lib/experience';
import { CatalogProvider, Finder, useCatalog } from './finder';

type Props={d:Dict;ar:boolean;history:{versionNo:number;snapshot:string}[];publish:(raw:string,expected:number)=>Promise<number>};
export default function Editor(props:Props){
  const [open,set]=useState(false);
  return <details className="sn-editor" onToggle={e=>set(e.currentTarget.open)}>
    <summary>{props.ar?'تخصيص الرئيسية':'Customise homepage'}</summary>
    {open&&<Draft {...props}/>}
  </details>;
}

function Draft({ar,d,history,publish}:Props){
  const t=(a:string,b:string)=>ar?a:b;
  const [draft,set]=useState<Experience>(()=>decode(history[0]?.snapshot));
  const [version,update]=useState(history[0]?.versionNo??0);
  const [preview,show]=useState(false);
  const [picker,pick]=useState(false);
  const [busy,lock]=useState(false);
  const [notice,say]=useState('');
  const {items}=useCatalog();
  const w=ar?draft.ar:draft.en;
  function edit(change:Partial<Experience>){set({...draft,...change});show(false);say('');}
  function move(i:number,delta:number){
    const order=[...draft.order];
    order.splice(i+delta,0,...order.splice(i,1));
    edit({order});
  }
  async function save(){
    lock(true);
    try{
      update(await publish(JSON.stringify(draft),version));
      say(t('حُفظت التغييرات','Changes saved'));
      show(false);
    }catch{say(t('تعذّر الحفظ. حدّث الصفحة وراجع النسخة الأخيرة.','Could not save. Reload and check the latest version.'));}
    finally{lock(false);}
  }
  return <fieldset disabled={busy}>
    <label>{t('استرجاع كمسودة','Restore as draft')}
      <select className="select" value="" onChange={e=>edit(e.target.value==='default'?defaults:decode(history[Number(e.target.value)].snapshot))}>
        <option disabled value="">{t('اختر نسخة','Choose version')}</option>
        <option value="default">{t('الإعدادات الأصلية','Defaults')}</option>
        {history.map((v,i)=><option key={v.versionNo} value={i}>#{v.versionNo}</option>)}
      </select>
    </label>
    <div className="sn-fields">
      <label>{t('الخط','Font')}<select className="select" value={draft.font} onChange={e=>edit({font:e.target.value})}><option value="plex">IBM Plex / Inter</option><option value="cairo">Cairo</option></select></label>
      <label>{t('المسافات','Spacing')}<select className="select" value={draft.spacing} onChange={e=>edit({spacing:e.target.value})}><option value="normal">{t('عادية','Standard')}</option><option value="relaxed">{t('واسعة','Relaxed')}</option></select></label>
    </div>
    <div className="sn-choices"><button onClick={()=>pick(true)}>{t('صورة المقدمة','Intro image')}</button>
      {draft.image&&<button onClick={()=>edit({image:''})}>{t('إزالة الصورة','Remove image')}</button>}</div>
    <MediaPicker d={d} open={picker} onClose={()=>pick(false)} onSelect={a=>{if(a)edit({image:a.id});pick(false);}}/>
    {w.map((_,i)=><div className="sn-fields" key={i}>
      {(['ar','en'] as const).map(lang=><label key={lang} dir={lang==='ar'?'rtl':'ltr'}>{defaults[lang][i]}
        <input className="input" value={draft[lang][i]} maxLength={i===1?180:i===0?74:48} onChange={e=>edit({[lang]:draft[lang].map((v,j)=>j===i?e.target.value:v)})}/>
      </label>)}
    </div>)}
    {draft.targets.map((href,i)=><label key={i}>{w[2+i]}<select className="select" value={href} onChange={e=>edit({targets:draft.targets.map((v,j)=>i===j?e.target.value:v)})}>{links.map(path=><option key={path}>{path}</option>)}</select></label>)}
    <h3>{t('ترتيب الأقسام وظهورها','Section order and visibility')}</h3>
    {draft.order.map((id,i)=><div className="sn-choices" key={id}>
      <label><input type="checkbox" checked={!draft.hidden.includes(id)} onChange={e=>edit({hidden:e.target.checked?draft.hidden.filter(v=>v!==id):[...draft.hidden,id]})}/> {w[8+sections.indexOf(id)]}</label>
      <button disabled={!i} onClick={()=>move(i,-1)}>{t('أعلى','Up')}</button>
      <button disabled={i===sections.length-1} onClick={()=>move(i,1)}>{t('أسفل','Down')}</button>
    </div>)}
    <h3>{t('ترشيحات سند','SNAD picks')}</h3>
    {needs.map((row,i)=><label key={i}>{row[ar?0:1]}
      <select className="select" value={draft.products[i]} onChange={e=>edit({products:draft.products.map((v,j)=>i===j?e.target.value:v)})}>
        <option value="">{t('تلقائي','Automatic')}</option>
        {items.map(p=><option key={p.id} value={p.slug}>{ar?p.nameAr:p.nameEn}</option>)}
      </select></label>)}
    <button className="btn-outline" onClick={()=>{try{decode(JSON.stringify(draft));say('');show(true);}catch{say(t('راجع الحقول الفارغة','Check empty fields'));}}}>{t('معاينة','Preview')}</button>
    {preview&&<div data-font={draft.font} data-space={draft.spacing}>
      <div className="sn-hero"><div className="sn-wrap"><div className="sn-intro"><h1>{w[0]}</h1><p>{w[1]}</p>
        <div>{draft.targets.map((href,i)=><span key={i} className="btn">{w[i+2]} · {href}</span>)}</div>
        {draft.image&&<Image unoptimized width={460} height={145} src={'/api/v1/media/'+draft.image+'/raw'} alt=""/>}</div>
        <CatalogProvider><Finder ar={ar} config={draft}/></CatalogProvider>
      </div></div>
      <p className="sn-section">{draft.order.filter(id=>!draft.hidden.includes(id)).map(id=>w[8+sections.indexOf(id)]).join(' · ')}</p>
      <button className="btn-primary" onClick={save}>{t('نشر التعديلات','Publish changes')}</button>
    </div>}
    <p role="status">{notice}</p>
  </fieldset>;
}

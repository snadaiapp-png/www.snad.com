export const key = 'experience.v1';
export const needs = [
  ['أزيد مبيعاتي','Grow sales','مبيعات|متجر|تسويق|sales|marketing|commerce|pos'],
  ['أخفّض مصاريفي','Control costs','تكاليف|مصروف|محاسب|account|cost|erp'],
  ['أنظّم حساباتي','Manage accounts','محاسب|فاتور|فواتير|account|invoice|erp'],
  ['أدير مخزوني','Track stock','مخزون|مستودع|inventory|stock|erp'],
  ['أتابع عملائي','Follow up with customers','عملاء|واتساب|crm|customer|whatsapp'],
  ['أفتح متجر','Open a store','متجر|تجارة إلكترونية|commerce|store'],
  ['أستفيد من الذكاء الاصطناعي','Explore AI','ذكاء|ذكي|ai |assistant'],
  ['أحتاج استشارة','Get advice','استشار|تدريب|consult|training']
];
export const sections = ['store','offers','solutions','ai','pricing','flow','why','faq','contact'];
export const links = ['#finder','/store','/solutions','/contact','/pricing','/register','/ai-employees','/max-deals'];
export const defaults = {
  ar: ['كل اللي تحتاجه لتكبر تجارتك','اختر احتياجك، وقارن الحلول، واطلب عرض سعر يناسب نشاطك.','اكتشف الحل المناسب','تصفّح المتجر','وش تحتاج اليوم؟','وش نشاطك؟','كم فرع عندك؟','وش أولويتك؟','متجر سند','عروض MAX','حلول حسب نشاطك','الموظفون الرقميون','الباقات والأسعار','كيف يعمل سند؟','ليه تختار سند؟','أسئلة شائعة','تواصل معنا'],
  en: ['Everything you need to grow','Choose a goal, compare solutions and request a quote for your business.','Find my solution','Browse the store','What do you need today?','What is your business?','How many locations?','What matters most?','SNAD Store','MAX Deals','By industry','AI assistants','Plans and pricing','How it works','Why SNAD?','FAQs','Contact us'],
  order: [...sections], hidden: [] as string[], targets: ['#finder','/store'],
  products: needs.map(() => ''), image: '', spacing: 'normal', font: 'plex'
};
export type Experience = typeof defaults;
export function decode(raw?: string): Experience {
  if (!raw) return defaults;
  const x: Experience = JSON.parse(raw);
  const list = (a: string[], max: number) => Array.isArray(a) && a.every(s => typeof s === 'string' && s.length <= max);
  if (![x.ar,x.en].every(a => list(a,180) && a.length === defaults.ar.length && a.every((v,i) => v.trim() && v.length <= (i === 1 ? 180 : i === 0 ? 74 : 48))) ||
    !list(x.order,16) || x.order.length !== sections.length || !sections.every(k => x.order.includes(k)) ||
    !list(x.hidden,16) || x.hidden.some(k => !sections.includes(k)) ||
    !list(x.targets,24) || x.targets.length !== 2 || !x.targets.every(k => links.includes(k)) ||
    !list(x.products,160) || x.products.length !== needs.length || x.products.some(p=>/[/?#]/.test(p)) ||
    typeof x.image !== 'string' || !/^[a-zA-Z0-9_-]{0,100}$/.test(x.image) ||
    !['normal','relaxed'].includes(x.spacing) || !['plex','cairo'].includes(x.font)) throw Error('INVALID_EXPERIENCE');
  const {ar,en,order,hidden,targets,products,image,spacing,font}=x;
  return {ar,en,order,hidden:[...new Set(hidden)],targets,products,image,spacing,font};
}

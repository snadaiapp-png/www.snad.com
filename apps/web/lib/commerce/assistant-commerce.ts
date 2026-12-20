/**
 * SNAD — AI Commerce Assistant (§31) + Smart Request (§32).
 * Rule-based NLU over live store data ONLY: prices, offers, terms, training,
 * shipping are read from the database. Unknown → escalate to human sales.
 * The assistant never invents prices, discounts, availability, delivery
 * times, warranties or features.
 */
import { prisma } from '@/lib/db';
import { resolveProductPrice, activeOffersForProduct } from './pricing-engine';
import { shippingOptionsFor } from './shipping-engine';
import { searchCatalog, suggestionsFor, normalizeArabic } from './search';
import { bestMatchForNeed } from './recommendations';

export type AssistantAction =
  | { kind: 'NONE' }
  | { kind: 'ADD_TO_CART'; productId: string; qty: number }
  | { kind: 'REQUEST_QUOTE'; productId: string; qty: number }
  | { kind: 'OPEN_TICKET'; subject: string }
  | { kind: 'PRODUCT_LINK'; slug: string };

export type AssistantResponse = {
  ar: string; en: string;
  sources: string[];
  products: { slug: string; nameAr: string; nameEn: string; effectivePrice: number; currency: string }[];
  action: AssistantAction;
  escalated: boolean;
};

const fmt = (n: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);

// Question-word stopwords (normalized forms) stripped before product lookup —
// conversational phrasing must not break the source-of-truth search.
const QUESTION_STOPWORDS = new Set(['كم', 'ما', 'ماذا', 'هو', 'هي', 'عن', 'رايك', 'يرجي', 'من', 'فضلك', 'هل', 'ايه', 'اي', 'ين', 'لوسمحت', 'سعر', 'اسعار', 'بكم', 'ثمن', 'price', 'cost', 'the', 'what', 'is', 'how', 'much', 'please']);

function searchQueryFrom(q: string): string {
  const n = normalizeArabic(q);
  const tokens = n.split(' ').filter((t) => t.length > 1 && !QUESTION_STOPWORDS.has(t));
  return tokens.join(' ');
}

async function findProduct(tenantId: string, q: string) {
  const cleaned = searchQueryFrom(q);
  if (!cleaned) return null;
  const res = await searchCatalog(tenantId, { q: cleaned, pageSize: 1 });
  return res.products[0] ?? null;
}

/** Main entry: answer a store question from real data. */
export async function storeAssistantAnswer(tenantId: string, q: string, country = 'SA'): Promise<AssistantResponse> {
  const s = normalizeArabic(q);
  const empty: AssistantResponse = { ar: '', en: '', sources: [], products: [], action: { kind: 'NONE' }, escalated: false };

  // --- Product price / details ---
  const productHits = /سعر|كم يكلف|كم سعر|price|cost|تكلفة/.test(s) || true; // fallthrough: product search first
  const found = await findProduct(tenantId, q);
  if (found) {
    const p = await prisma.product.findUnique({ where: { slug: found.slug } });
    if (p) {
      const price = await resolveProductPrice(p);
      const offers = await activeOffersForProduct(p);
      const sources = ['Product', 'Offer'];
      const wantsPrice = /سعر|كم|price|cost/.test(s);
      const wantsTerms = /ضمان|warranty|شروط|terms|استرجاع|return/.test(s);
      const wantsTraining = /تدريب|training/.test(s);
      if (wantsTerms) {
        return {
          ...empty,
          ar: `«${p.nameAr}» — الضمان: ${p.warrantyAr ?? 'غير محدد'}. الاسترجاع: ${p.returnTermsAr ?? 'غير محدد'}. شروط الشراء: ${p.purchaseTermsAr ?? 'غير محددة'}.`,
          en: `"${p.nameEn}" — Warranty: ${p.warrantyEn ?? 'not specified'}. Returns: ${p.returnTermsEn ?? 'not specified'}. Purchase terms: ${p.purchaseTermsEn ?? 'not specified'}.`,
          sources, products: [{ slug: p.slug, nameAr: p.nameAr, nameEn: p.nameEn, effectivePrice: price.effectivePrice, currency: 'SAR' }],
          action: { kind: 'PRODUCT_LINK', slug: p.slug },
        };
      }
      if (wantsTraining) {
        const opts = await prisma.trainingOption.findMany({ where: { tenantId, active: true, OR: [{ productId: p.id }, { productId: null }] }, orderBy: { position: 'asc' } });
        return {
          ...empty,
          ar: `خيارات التدريب لـ«${p.nameAr}»: ${opts.map((o) => `${o.nameAr}${o.price > 0 ? ` (${fmt(o.price)} ر.س)` : ' (مجاني)'}`).join('، ')}.`,
          en: `Training options for "${p.nameEn}": ${opts.map((o) => `${o.nameEn}${o.price > 0 ? ` (${fmt(o.price)} SAR)` : ' (free)'}`).join(', ')}.`,
          sources: [...sources, 'TrainingOption'],
          products: [{ slug: p.slug, nameAr: p.nameAr, nameEn: p.nameEn, effectivePrice: price.effectivePrice, currency: 'SAR' }],
          action: { kind: 'PRODUCT_LINK', slug: p.slug },
        };
      }
      // Default: price + offer answer
      const offerLine = price.appliedOffer
        ? (price.offerEndsAt ? ` — عرض «${price.appliedOffer.nameAr}» ساري حتى ${new Date(price.offerEndsAt).toLocaleDateString('ar-SA-u-nu-latn')}` : '')
        : '';
      return {
        ...empty,
        ar: `سعر «${p.nameAr}»: ${fmt(price.effectivePrice)} ر.س${price.savings > 0 ? ` (بدلًا من ${fmt(price.basePrice)} — توفير ${fmt(price.savings)} ر.س${offerLine})` : ''}. الضريبة ${Math.round(p.vatRate * 100)}٪ تُضاف عند الإتمام. المتوفر: ${p.stock}.`,
        en: `"${p.nameEn}" price: ${fmt(price.effectivePrice)} SAR${price.savings > 0 ? ` (was ${fmt(price.basePrice)} — save ${fmt(price.savings)} SAR${offerLine})` : ''}. VAT ${Math.round(p.vatRate * 100)}% added at checkout. In stock: ${p.stock}.`,
        sources, products: [{ slug: p.slug, nameAr: p.nameAr, nameEn: p.nameEn, effectivePrice: price.effectivePrice, currency: 'SAR' }],
        action: p.quoteOnly ? { kind: 'REQUEST_QUOTE', productId: p.id, qty: 1 } : { kind: 'ADD_TO_CART', productId: p.id, qty: 1 },
      };
    }
  }

  // --- Shipping ---
  if (/شحن|توصيل|delivery|shipping/.test(s)) {
    const opts = await shippingOptionsFor(tenantId, country, 3, 500);
    return {
      ...empty,
      ar: `خيارات الشحن${country === 'SA' ? ' داخل السعودية' : ''}: ${opts.map((o) => `${o.nameAr} ${fmt(o.cost)} ر.س (${o.etaMinDays}-${o.etaMaxDays} أيام — تقدير غير مضمون)`).join('؛ ')}.`,
      en: `Shipping options: ${opts.map((o) => `${o.nameEn} ${fmt(o.cost)} SAR (${o.etaMinDays}-${o.etaMaxDays} days — estimate)`).join('; ')}.`,
      sources: ['ShippingZone', 'ShippingMethod'],
    };
  }

  // --- Offers ---
  if (/عرض|عروض|خصم|offer|discount|sale/.test(s)) {
    const offers = await prisma.offer.findMany({ where: { tenantId, status: 'PUBLISHED', endsAt: { gte: new Date() } }, take: 5 });
    return {
      ...empty,
      ar: offers.length ? `العروض الجارية: ${offers.map((o) => `${o.nameAr} (${o.type === 'PERCENT' ? `${fmt(o.value)}٪` : `${fmt(o.value)} ر.س خصم`})${o.endsAt ? ` — ينتهي ${new Date(o.endsAt).toLocaleDateString('ar-SA-u-nu-latn')}` : ''}`).join('؛ ')}.` : 'لا توجد عروض جارية حاليًا.',
      en: offers.length ? `Active offers: ${offers.map((o) => `${o.nameEn} (${o.type === 'PERCENT' ? `${fmt(o.value)}%` : `${fmt(o.value)} SAR off`})${o.endsAt ? ` — ends ${new Date(o.endsAt).toISOString().slice(0, 10)}` : ''}`).join('; ')}.` : 'No active offers right now.',
      sources: ['Offer'],
    };
  }

  // --- Compare two products ---
  if (/قارن|مقارنة|compare/.test(s)) {
    const res = await searchCatalog(tenantId, { q, pageSize: 2 });
    if (res.products.length === 2) {
      const [a, b] = res.products;
      return {
        ...empty,
        ar: `مقارنة: «${a.nameAr}» بسعر ${fmt(a.effectivePrice)} ر.س مقابل «${b.nameAr}» بسعر ${fmt(b.effectivePrice)} ر.س. الفرق: ${fmt(Math.abs(a.effectivePrice - b.effectivePrice))} ر.س.`,
        en: `Compare: "${a.nameEn}" at ${fmt(a.effectivePrice)} SAR vs "${b.nameEn}" at ${fmt(b.effectivePrice)} SAR. Difference: ${fmt(Math.abs(a.effectivePrice - b.effectivePrice))} SAR.`,
        sources: ['Product'],
        products: res.products.map((p) => ({ slug: p.slug, nameAr: p.nameAr, nameEn: p.nameEn, effectivePrice: p.effectivePrice, currency: 'SAR' })),
      };
    }
  }

  // --- Suggest / recommend ---
  if (/اقترح|أنصح|ينصح|recommend|suggest|احتاج|أحتاج/.test(s)) {
    const recs = await bestMatchForNeed(tenantId, q, { limit: 3 });
    if (recs.length > 0) {
      return {
        ...empty,
        ar: `بناءً على احتياجك: ${recs.map((r) => `«${r.card.nameAr}» (${fmt(r.card.effectivePrice)} ر.س)`).join('، ')}. هذه منتجات متاحة فعليًا في المتجر.`,
        en: `Based on your need: ${recs.map((r) => `"${r.card.nameEn}" (${fmt(r.card.effectivePrice)} SAR)`).join(', ')}. These are real, in-catalog products.`,
        sources: ['Product', 'RecommendationEngine'],
        products: recs.map((r) => ({ slug: r.card.slug, nameAr: r.card.nameAr, nameEn: r.card.nameEn, effectivePrice: r.card.effectivePrice, currency: 'SAR' })),
      };
    }
  }

  // --- Ticket ---
  if (/تذكرة|شكوى|مشكلة|ticket|issue|complain/.test(s)) {
    return {
      ...empty,
      ar: 'أستطيع فتح تذكرة دعم لك — أرسل رقم الجوال أو البريد ووصفًا قصيرًا للمشكلة، أو افتحها مباشرة من صفحة الدعم.',
      en: 'I can open a support ticket — send your phone/email and a short description, or open it from the support page.',
      sources: ['Ticket'],
      action: { kind: 'OPEN_TICKET', subject: q.slice(0, 80) },
    };
  }

  // --- Unknown → Escalate (honest fallback) ---
  const suggestions = await suggestionsFor(tenantId, q, 3);
  return {
    ...empty,
    ar: suggestions.length
      ? `لم أجد إجابة قاطعة — أقرب نتائج في المتجر: ${suggestions.map((x) => x.label).join('، ')}. للاستفسارات المعقدة أحوّلك إلى فريق المبيعات البشري.`
      : 'لا أعرف الإجابة بدقة — سأحوّلك إلى فريق المبيعات البشري لمساعدتك.',
    en: suggestions.length
      ? `No certain answer — closest store matches: ${suggestions.map((x) => x.labelEn).join(', ')}. For complex inquiries I will escalate to a human sales rep.`
      : `I don't know the answer precisely — escalating you to a human sales representative.`,
    sources: suggestions.length ? ['Product'] : [],
    products: suggestions.map((x) => ({ slug: x.slug, nameAr: x.label, nameEn: x.labelEn, effectivePrice: 0, currency: 'SAR' })),
    escalated: true,
  };
}

// ---------- Smart Request (§32) ----------

export type StructuredNeed = {
  keywords: string[];
  budget: number | null;
  wantsTraining: boolean;
  wantsSupport: boolean;
  wantsMultiBranch: boolean;
  wantsAI: boolean;
};

export function parseNeed(text: string): StructuredNeed {
  const s = normalizeArabic(text);
  const budgetMatch = s.match(/(\d{2,7})\s*(ريال|ر\.?س|sar|usd|دولار)?/);
  let budget: number | null = budgetMatch ? Number(budgetMatch[1]) : null;
  if (budget != null && /دولار|usd/.test(s)) budget = Math.round(budget * 3.75); // honest static peg for parsing only
  const wantsTraining = /تدريب|training/.test(s);
  const wantsSupport = /دعم|support|صيانة/.test(s);
  const wantsMultiBranch = /فرع|فروع|متجرين|متاجر|branch|branches|multi/.test(s);
  const wantsAI = /ذكاء|تنبؤ|تحليل|ai|forecast|analytics/.test(s);
  const stop = new Set(['احتاج', 'اريد', 'أريد', 'من فضلك', 'لو سمحت', 'need', 'want', 'with', 'and', 'the', 'for', 'مع', 'على', 'في', 'الى', 'إلى', 'نظام', 'system']);
  const keywords = s.split(' ').filter((t) => t.length > 2 && !stop.has(t));
  return { keywords, budget, wantsTraining, wantsSupport, wantsMultiBranch, wantsAI };
}

export type SmartRequestResult = {
  structured: StructuredNeed;
  matches: { slug: string; nameAr: string; nameEn: string; effectivePrice: number; reason: string }[];
  honestNote: string;
};

/** Convert free text → structured requirements → suggest ONLY real products. */
export async function smartRequest(tenantId: string, text: string): Promise<SmartRequestResult> {
  const structured = parseNeed(text);
  const matches = await bestMatchForNeed(tenantId, text, { budget: structured.budget, limit: 3 });
  const extras: string[] = [];
  if (structured.wantsTraining) extras.push('تدريب');
  if (structured.wantsSupport) extras.push('دعم فني');
  if (structured.wantsMultiBranch) extras.push('تجهيز متعدد الفروع');
  if (structured.wantsAI) extras.push('وحدة تحليلات/تنبؤ');
  return {
    structured,
    matches: matches.map((m) => ({ slug: m.card.slug, nameAr: m.card.nameAr, nameEn: m.card.nameEn, effectivePrice: m.card.effectivePrice, reason: m.reason })),
    honestNote: matches.length
      ? `مبني على ${matches.length} منتج موجود فعليًا في الكتالوج${extras.length ? ` + إمكانية إضافة: ${extras.join('، ')}` : ''}.`
      : 'لا يوجد منتج مطابق في الكتالوج حاليًا — سيتم تحويل طلبك لفريق المبيعات (لم نخترع منتجات غير موجودة).',
  };
}

/**
 * SNAD — Pricing authority. The database (PricingPlan) is the single source
 * of truth; public pages render what this module returns, and any future
 * order/subscription MUST recompute totals server-side from here.
 * The client can never impose a price.
 */
import { prisma } from '@/lib/db';

export type PublicPlan = {
  key: string; nameAr: string; nameEn: string;
  basePrice: number; discountPct: number; finalPrice: number;
  currency: string; period: string; taxRate: number;
  trialDays: number; featured: boolean;
  badgeAr: string | null; badgeEn: string | null;
  featuresAr: string[]; featuresEn: string[];
};

export function computePlanTotals(basePrice: number, discountPct: number, taxRate: number) {
  const afterDiscount = Math.max(0, Math.round(basePrice * (1 - Math.min(100, Math.max(0, discountPct)) / 100) * 100) / 100);
  const tax = Math.round(afterDiscount * Math.max(0, taxRate) * 100) / 100;
  const total = Math.round((afterDiscount + tax) * 100) / 100;
  return { afterDiscount, tax, total };
}

function withinWindow(startsAt: Date | null, endsAt: Date | null): boolean {
  const now = Date.now();
  if (startsAt && startsAt.getTime() > now) return false;
  if (endsAt && endsAt.getTime() < now) return false;
  return true;
}

function toPublic(p: {
  key: string; nameAr: string; nameEn: string; basePrice: number; discountPct: number;
  currency: string; period: string; taxRate: number; trialDays: number; featured: boolean;
  badgeAr: string | null; badgeEn: string | null; featuresAr: string; featuresEn: string;
}): PublicPlan {
  const { afterDiscount } = computePlanTotals(p.basePrice, p.discountPct, p.taxRate);
  const parse = (s: string): string[] => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
  return {
    key: p.key, nameAr: p.nameAr, nameEn: p.nameEn,
    basePrice: p.basePrice, discountPct: p.discountPct, finalPrice: afterDiscount,
    currency: p.currency, period: p.period, taxRate: p.taxRate, trialDays: p.trialDays,
    featured: p.featured, badgeAr: p.badgeAr, badgeEn: p.badgeEn,
    featuresAr: parse(p.featuresAr), featuresEn: parse(p.featuresEn),
  };
}

/**
 * Fallback only — used when no plan is published yet, so the public site never
 * shows an empty pricing section. Once the admin publishes plans, the DB wins.
 */
export const FALLBACK_PLANS: PublicPlan[] = [
  {
    key: 'starter', nameAr: 'البداية', nameEn: 'Starter',
    basePrice: 799, discountPct: 0, finalPrice: 799, currency: 'SAR', period: 'MONTHLY',
    taxRate: 0.15, trialDays: 14, featured: false, badgeAr: null, badgeEn: null,
    featuresAr: ['مستخدمان ونقطة بيع واحدة', 'المساعد الذكي والتقارير الأساسية'],
    featuresEn: ['2 users, 1 POS terminal', 'AI assistant & basic reports'],
  },
  {
    key: 'growth', nameAr: 'النمو', nameEn: 'Growth',
    basePrice: 1150, discountPct: 0, finalPrice: 1150, currency: 'SAR', period: 'MONTHLY',
    taxRate: 0.15, trialDays: 14, featured: true, badgeAr: 'الأكثر اختيارًا', badgeEn: 'Most popular',
    featuresAr: ['١٠ مستخدمين و٥ نقاط بيع', 'مساعد ذكي كامل وسوق التكاملات'],
    featuresEn: ['10 users, 5 POS terminals', 'Full AI assistant & integrations marketplace'],
  },
  {
    key: 'scale', nameAr: 'التوسع', nameEn: 'Scale',
    basePrice: 2050, discountPct: 0, finalPrice: 2050, currency: 'SAR', period: 'MONTHLY',
    taxRate: 0.15, trialDays: 14, featured: false, badgeAr: null, badgeEn: null,
    featuresAr: ['مستخدمون غير محدودين', 'تكاملات مخصصة و مدير نجاح مخصص'],
    featuresEn: ['Unlimited users', 'Custom integrations & dedicated success manager'],
  },
];

export async function getPublishedPlans(): Promise<{ plans: PublicPlan[]; source: 'DB' | 'FALLBACK' }> {
  const rows = await prisma.pricingPlan.findMany({
    where: { status: 'PUBLISHED', visible: true },
    orderBy: [{ position: 'asc' }, { basePrice: 'asc' }],
  });
  const valid = rows.filter((r) => withinWindow(r.startsAt, r.endsAt));
  if (valid.length === 0) return { plans: FALLBACK_PLANS, source: 'FALLBACK' };
  return { plans: valid.map(toPublic), source: 'DB' };
}

/**
 * Server-side recalculation for any priced operation.
 * Client-sent prices are IGNORED — this is the price-tampering defense.
 */
export function recomputeTotals(
  items: { unitPrice: number; qty: number }[],
  taxRate: number,
): { subtotal: number; tax: number; total: number } {
  const subtotal = Math.round(
    items.reduce((sum, it) => sum + Math.max(0, it.unitPrice) * Math.max(0, it.qty), 0) * 100,
  ) / 100;
  const tax = Math.round(subtotal * Math.max(0, taxRate) * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;
  return { subtotal, tax, total };
}

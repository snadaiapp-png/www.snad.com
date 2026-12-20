/**
 * SNAD — Currency Engine (§12). MANUAL rates until an exchange-rate provider is
 * actually connected — the UI must never claim real-time FX. Settlement is
 * always SAR (base); display conversion is a convenience snapshot.
 */
import { prisma } from '@/lib/db';
import { round2 } from './pricing-engine';

export type CurrencyRow = {
  code: string; nameAr: string; nameEn: string; symbol: string;
  rateToBase: number; isBase: boolean; source: 'MANUAL' | 'PROVIDER';
  providerName: string | null; roundingDecimals: number; updatedAt: string;
};

export async function listCurrencies(): Promise<CurrencyRow[]> {
  const rows = await prisma.currency.findMany({ where: { active: true }, orderBy: { position: 'asc' } });
  return rows.map((c) => ({
    code: c.code, nameAr: c.nameAr, nameEn: c.nameEn, symbol: c.symbol,
    rateToBase: c.rateToBase, isBase: c.isBase,
    source: c.source as 'MANUAL' | 'PROVIDER', providerName: c.providerName,
    roundingDecimals: c.roundingDecimals, updatedAt: c.updatedAt.toISOString(),
  }));
}

export async function getCurrency(code: string): Promise<CurrencyRow | null> {
  const rows = await listCurrencies();
  return rows.find((c) => c.code === code.toUpperCase()) ?? null;
}

/** Convert an SAR amount into the display currency using the stored rate. */
export function convertFromSAR(amountSAR: number, cur: CurrencyRow): number {
  if (cur.isBase || cur.rateToBase <= 0) return roundBy(amountSAR, cur.roundingDecimals);
  const v = amountSAR / cur.rateToBase;
  return roundBy(v, cur.roundingDecimals);
}

export function convertToSAR(amount: number, cur: CurrencyRow): number {
  if (cur.isBase) return round2(amount);
  return round2(amount * cur.rateToBase);
}

export function roundBy(v: number, decimals: number): number {
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

export function formatMoney(amount: number, cur: CurrencyRow, locale: 'ar' | 'en' = 'ar'): string {
  const num = new Intl.NumberFormat(locale === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US', {
    minimumFractionDigits: cur.roundingDecimals, maximumFractionDigits: cur.roundingDecimals,
  }).format(amount);
  return `${num} ${cur.symbol}`;
}

/** Rate provenance line shown in the UI — honest about the source. */
export function rateProvenance(cur: CurrencyRow, locale: 'ar' | 'en'): string {
  if (cur.isBase) return locale === 'ar' ? 'عملة التسوية الأساسية' : 'Base settlement currency';
  return cur.source === 'PROVIDER' && cur.providerName
    ? (locale === 'ar' ? `سعر من مزود السعر الصرفي (${cur.providerName})` : `Rate from provider (${cur.providerName})`)
    : (locale === 'ar'
      ? `سعر يدوي (آخر تحديث ${new Date(cur.updatedAt).toLocaleDateString('ar-SA-u-nu-latn')}) — ليست أسعارًا لحظية`
      : `Manual rate (updated ${new Date(cur.updatedAt).toISOString().slice(0, 10)}) — not real-time`);
}

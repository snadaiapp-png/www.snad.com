/**
 * SNAD — Shipping & Delivery Engine (§14/§15).
 * Zones match countries ("*" = everywhere). All times are ESTIMATES — the UI
 * must present earliest/latest windows, never guaranteed dates.
 */
import { prisma } from '@/lib/db';
import { round2 } from './pricing-engine';

export type ShippingOption = {
  id: string; methodId: string; zoneId: string;
  nameAr: string; nameEn: string; type: string;
  cost: number; etaMinDays: number; etaMaxDays: number;
  noteAr: string; noteEn: string;
};

function zoneMatches(countries: string, country: string): boolean {
  try {
    const list: string[] = JSON.parse(countries);
    return list.includes('*') || list.includes(country.toUpperCase());
  } catch { return false; }
}

export async function shippingOptionsFor(tenantId: string, country: string, weightKg: number, orderValueSAR: number): Promise<ShippingOption[]> {
  const zones = await prisma.shippingZone.findMany({
    where: { tenantId, active: true },
    include: { methods: { where: { active: true }, orderBy: { position: 'asc' } } },
    orderBy: { position: 'asc' },
  });
  const out: ShippingOption[] = [];
  for (const z of zones) {
    if (!zoneMatches(z.countries, country)) continue;
    for (const m of z.methods) {
      let cost = 0; let eligible = true;
      let noteAr = 'تقدير تسليم — غير مضمون'; let noteEn = 'Delivery estimate — not guaranteed';
      if (m.type === 'FIXED') cost = m.cost;
      else if (m.type === 'FREE') {
        if (m.freeOver == null || orderValueSAR < m.freeOver) eligible = false;
        else { cost = 0; noteAr = 'شحن مجاني — ينطبق على هذا الطلب'; noteEn = 'Free shipping — applies to this order'; }
      } else if (m.type === 'WEIGHT') {
        if (weightKg <= 0) eligible = false; // weight-based shipping is meaningless with zero weight
        else {
          cost = round2(m.cost + (m.costPerKg ?? 0) * Math.max(0, weightKg));
          noteAr = `محسوب بالوزن (${weightKg.toFixed(1)} كجم)`; noteEn = `Weight-based (${weightKg.toFixed(1)} kg)`;
        }
      } else if (m.type === 'ORDER_VALUE') {
        if (m.minOrderValue != null && orderValueSAR < m.minOrderValue) eligible = false;
        cost = m.cost;
      }
      if (!eligible) continue;
      out.push({
        id: `${z.id}:${m.id}`, methodId: m.id, zoneId: z.id,
        nameAr: m.nameAr, nameEn: m.nameEn, type: m.type,
        cost, etaMinDays: m.etaMinDays, etaMaxDays: m.etaMaxDays, noteAr, noteEn,
      });
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/** Validate a shipping method server-side (client cannot inject a method/price). */
export async function validateShippingMethod(tenantId: string, methodId: string, country: string, weightKg: number, orderValueSAR: number): Promise<ShippingOption | null> {
  const opts = await shippingOptionsFor(tenantId, country, weightKg, orderValueSAR);
  return opts.find((o) => o.methodId === methodId) ?? null;
}

export type DeliveryOptionRow = {
  id: string; nameAr: string; nameEn: string; type: string; cost: number;
  etaMinDays: number; etaMaxDays: number; conditionsAr: string | null; conditionsEn: string | null;
};

export async function deliveryOptionsFor(tenantId: string, country: string, allDigital = true): Promise<DeliveryOptionRow[]> {
  const rows = await prisma.deliveryOption.findMany({ where: { tenantId, active: true }, orderBy: { position: 'asc' } });
  return rows
    .filter((r) => zoneMatches(r.countries, country))
    .filter((r) => allDigital || r.type !== 'DIGITAL')
    .map((r) => ({
      id: r.id, nameAr: r.nameAr, nameEn: r.nameEn, type: r.type, cost: r.cost,
      etaMinDays: r.etaMinDays, etaMaxDays: r.etaMaxDays,
      conditionsAr: r.conditionsAr, conditionsEn: r.conditionsEn,
    }));
}

export async function validateDeliveryOption(tenantId: string, optionId: string, country: string, allDigital = true): Promise<DeliveryOptionRow | null> {
  const opts = await deliveryOptionsFor(tenantId, country, allDigital);
  return opts.find((o) => o.id === optionId) ?? null;
}

/** Earliest/latest estimate dates from "now" — presented as windows only. */
export function estimateWindow(etaMinDays: number, etaMaxDays: number, now = Date.now()) {
  return {
    earliest: new Date(now + etaMinDays * 86400000).toISOString(),
    latest: new Date(now + etaMaxDays * 86400000).toISOString(),
  };
}

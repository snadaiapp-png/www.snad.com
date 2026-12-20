// SANAD AI — Live insights & forecast, computed from the tenant's real aggregates.

import { prisma } from '@/lib/db';

export type Insight = { severity: 'INFO' | 'WARN' | 'GOOD'; ar: string; en: string; link?: string };

export async function computeInsights(tenantId: string): Promise<Insight[]> {
  const insights: Insight[] = [];
  const now = Date.now();

  // 1) Overdue invoices
  const overdue = await prisma.invoice.findMany({
    where: { tenantId, status: { in: ['UNPAID'] }, dueDate: { lt: new Date() } },
    select: { invoiceNo: true, total: true },
  });
  if (overdue.length > 0) {
    insights.push({
      severity: 'WARN',
      ar: `${overdue.length} فاتورة تجاوزت تاريخ الاستحقاق بقيمة ${Math.round(overdue.reduce((s, i) => s + i.total, 0))} ر.س — يُنصح بالمتابعة الآن.`,
      en: `${overdue.length} invoice(s) past their due date totaling ${Math.round(overdue.reduce((s, i) => s + i.total, 0))} SAR — follow up now.`,
      link: '/invoices',
    });
  }

  // 2) Stalled opportunities (no WON/LOST, older than 14 days, stage NEGOTIATION/PROPOSAL)
  const stalled = await prisma.opportunity.findMany({
    where: { tenantId, stage: { in: ['NEGOTIATION', 'PROPOSAL'] }, createdAt: { lt: new Date(now - 14 * 86400000) } },
    select: { title: true, value: true },
  });
  if (stalled.length > 0) {
    insights.push({
      severity: 'WARN',
      ar: `${stalled.length} فرصة بيعية متعثرة لأكثر من ١٤ يومًا (قيمة ${Math.round(stalled.reduce((s, o) => s + o.value, 0))} ر.س) — أعد تقييمها أو أغلقها.`,
      en: `${stalled.length} opportunity(ies) stalled over 14 days (value ${Math.round(stalled.reduce((s, o) => s + o.value, 0))} SAR) — re-evaluate or close them.`,
      link: '/opportunities',
    });
  }

  // 3) Low stock products
  const lowStock = await prisma.product.findMany({
    where: { tenantId, status: 'ACTIVE', stock: { lte: 15 } },
    select: { nameAr: true, nameEn: true, stock: true },
    take: 3,
  });
  if (lowStock.length > 0) {
    insights.push({
      severity: 'INFO',
      ar: `منتجات بمخزون منخفض: ${lowStock.map((p) => p.nameAr).join('، ')} — أعد التزويد قبل نفادها.`,
      en: `Low-stock products: ${lowStock.map((p) => p.nameEn).join(', ')} — restock before they run out.`,
      link: '/products',
    });
  }

  // 4) Open urgent tickets
  const urgent = await prisma.ticket.count({ where: { tenantId, priority: 'URGENT', status: { in: ['OPEN', 'PENDING'] } } });
  if (urgent > 0) {
    insights.push({
      severity: 'WARN',
      ar: `${urgent} تذكرة عاجلة بحاجة إلى استجابة اليوم.`,
      en: `${urgent} urgent ticket(s) need a response today.`,
      link: '/tickets',
    });
  }

  // 5) Positive signal: won opportunities this month
  const won = await prisma.opportunity.findMany({
    where: { tenantId, stage: 'WON', createdAt: { gte: new Date(now - 30 * 86400000) } },
    select: { value: true },
  });
  if (won.length > 0) {
    insights.push({
      severity: 'GOOD',
      ar: `أُكسبت ${won.length} فرصة خلال ٣٠ يومًا بقيمة ${Math.round(won.reduce((s, o) => s + o.value, 0))} ر.س.`,
      en: `${won.length} opportunity(ies) won in the last 30 days worth ${Math.round(won.reduce((s, o) => s + o.value, 0))} SAR.`,
      link: '/opportunities',
    });
  }

  return insights;
}

/** 7-day demand forecast: 14-day moving average of daily order totals, dampened by trend. */
export async function forecastNextWeek(tenantId: string): Promise<{ avgDaily: number; trendPct: number; next7: number; basisDays: number }> {
  const since = new Date(Date.now() - 14 * 86400000);
  const orders = await prisma.order.findMany({
    where: { tenantId, status: { not: 'CANCELLED' }, createdAt: { gte: since } },
    select: { total: true, createdAt: true },
  });
  if (orders.length < 2) return { avgDaily: 0, trendPct: 0, next7: 0, basisDays: orders.length };

  const byDay = new Map<string, number>();
  for (const o of orders) {
    const k = o.createdAt.toISOString().slice(0, 10);
    byDay.set(k, (byDay.get(k) ?? 0) + o.total);
  }
  const days = [...byDay.keys()].sort();
  const half = Math.floor(days.length / 2);
  const firstHalf = days.slice(0, half).reduce((s, d) => s + byDay.get(d)!, 0) / Math.max(1, half);
  const secondHalf = days.slice(half).reduce((s, d) => s + byDay.get(d)!, 0) / Math.max(1, days.length - half);
  const trend = firstHalf > 0 ? (secondHalf - firstHalf) / firstHalf : 0;
  const avgDaily = [...byDay.values()].reduce((s, v) => s + v, 0) / days.length;
  const clampTrend = Math.max(-0.5, Math.min(0.5, trend));
  const next7 = Math.round(avgDaily * 7 * (1 + clampTrend * 0.5));
  return { avgDaily: Math.round(avgDaily), trendPct: Math.round(trend * 100), next7, basisDays: orders.length };
}

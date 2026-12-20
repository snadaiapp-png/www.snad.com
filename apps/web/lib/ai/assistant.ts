// SANAD Assistant — rule-based NLU over live tenant data.
// Matches Arabic/English intents and answers from real queries (no external AI service).

import { prisma } from '@/lib/db';

export type AssistantReply = { ar: string; en: string; sources: string[] };

function fmt(n: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
}

export async function assistantAnswer(tenantId: string, q: string): Promise<AssistantReply> {
  const s = q.toLowerCase();
  const sources: string[] = [];

  // New / recent orders
  if (/(طلبات?|أوردر|orders?|new orders)/i.test(q)) {
    const newOrders = await prisma.order.count({ where: { tenantId, status: 'NEW' } });
    const weekOrders = await prisma.order.count({ where: { tenantId, createdAt: { gte: new Date(Date.now() - 7 * 86400000) } } });
    const weekSales = await prisma.order.aggregate({ where: { tenantId, createdAt: { gte: new Date(Date.now() - 7 * 86400000) }, status: { not: 'CANCELLED' } }, _sum: { total: true } });
    sources.push('Order');
    return {
      ar: `لديك ${fmt(newOrders)} طلب جديد، و${fmt(weekOrders)} طلب خلال آخر ٧ أيام بمبيعات ${fmt(weekSales._sum.total ?? 0)} ر.س.`,
      en: `You have ${fmt(newOrders)} new order(s); ${fmt(weekOrders)} orders in the last 7 days worth ${fmt(weekSales._sum.total ?? 0)} SAR.`,
      sources,
    };
  }

  // Top product
  if (/(أفضل منتج|الأكثر مبيع|best seller|top product)/i.test(q)) {
    const g = await prisma.orderItem.groupBy({
      by: ['productId'], where: { order: { tenantId, status: { not: 'CANCELLED' } } },
      _sum: { qty: true }, orderBy: { _sum: { qty: 'desc' } }, take: 1,
    });
    if (g.length === 0) return { ar: 'لا توجد مبيعات بعد.', en: 'No sales recorded yet.', sources: ['OrderItem'] };
    const p = await prisma.product.findUnique({ where: { id: g[0].productId } });
    sources.push('OrderItem', 'Product');
    return {
      ar: `المنتج الأكثر مبيعًا هو «${p?.nameAr}» بكمية ${fmt(g[0]._sum.qty ?? 0)}.`,
      en: `The top product is "${p?.nameEn}" with ${fmt(g[0]._sum.qty ?? 0)} units sold.`,
      sources,
    };
  }

  // Tickets
  if (/(تذاكر|دعم|support|tickets?)/i.test(q)) {
    const open = await prisma.ticket.count({ where: { tenantId, status: { in: ['OPEN', 'PENDING'] } } });
    const urgent = await prisma.ticket.count({ where: { tenantId, status: { in: ['OPEN', 'PENDING'] }, priority: 'URGENT' } });
    sources.push('Ticket');
    return {
      ar: `لديك ${fmt(open)} تذكرة نشطة، منها ${fmt(urgent)} عاجلة تحتاج استجابة اليوم.`,
      en: `You have ${fmt(open)} active ticket(s), of which ${fmt(urgent)} are urgent.`,
      sources,
    };
  }

  // Top customers
  if (/(أعلى العملاء|العملاء الأكثر|top customers?|best customers?)/i.test(q)) {
    const g = await prisma.order.groupBy({
      by: ['customerId'], where: { tenantId, status: { not: 'CANCELLED' }, customerId: { not: null } },
      _sum: { total: true }, orderBy: { _sum: { total: 'desc' } }, take: 3,
    });
    if (g.length === 0) return { ar: 'لا توجد مشتريات مسجلة.', en: 'No purchases recorded.', sources: ['Order'] };
    const ids = g.map((x) => x.customerId!);
    const cs = await prisma.customer.findMany({ where: { id: { in: ids } } });
    const names = g.map((x) => {
      const c = cs.find((c) => c.id === x.customerId);
      return `${c?.name ?? '?'} (${fmt(x._sum.total ?? 0)})`;
    });
    sources.push('Order', 'Customer');
    return { ar: `أعلى العملاء شراءً: ${names.join('، ')}.`, en: `Top customers: ${names.join(', ')}.`, sources };
  }

  // Forecast
  if (/(توقع|متوقع|forecast|expect)/i.test(q)) {
    const since = new Date(Date.now() - 14 * 86400000);
    const orders = await prisma.order.findMany({
      where: { tenantId, status: { not: 'CANCELLED' }, createdAt: { gte: since } },
      select: { total: true },
    });
    if (orders.length < 2) return { ar: 'بيانات غير كافية للتوقع — نحتاج طلبين على الأقل خلال أسبوعين.', en: 'Not enough data for a forecast — at least two orders in two weeks are needed.', sources: ['Order'] };
    const total = orders.reduce((s, o) => s + o.total, 0);
    const avg = total / 14;
    sources.push('Order');
    return {
      ar: `بناءً على متوسط الأسبوعين الأخيرين، التوقع للأسبوع القادم ≈ ${fmt(Math.round(avg * 7))} ر.س.`,
      en: `Based on the last 14 days' average, next week's forecast ≈ ${fmt(Math.round(avg * 7))} SAR.`,
      sources,
    };
  }

  // Leads
  if (/(عميل محتمل|محتملين|leads?)/i.test(q)) {
    const fresh = await prisma.lead.count({ where: { tenantId, status: 'NEW' } });
    const hot = await prisma.lead.count({ where: { tenantId, score: { gte: 70 } } });
    sources.push('Lead');
    return {
      ar: `لديك ${fmt(fresh)} عميل محتمل جديد و${fmt(hot)} عميل بدرجة اهتمام ٧٠+.`,
      en: `You have ${fmt(fresh)} new lead(s) and ${fmt(hot)} lead(s) scoring 70+.`,
      sources,
    };
  }

  // Unpaid invoices
  if (/(فواتير|فاتورة|invoices?|unpaid|overdue)/i.test(q)) {
    const unpaid = await prisma.invoice.findMany({ where: { tenantId, status: { in: ['UNPAID', 'OVERDUE'] } }, select: { total: true } });
    const sum = unpaid.reduce((x, i) => x + i.total, 0);
    sources.push('Invoice');
    return {
      ar: `لديك ${fmt(unpaid.length)} فاتورة غير مسددة بإجمالي ${fmt(sum)} ر.س.`,
      en: `You have ${fmt(unpaid.length)} unsettled invoice(s) totaling ${fmt(sum)} SAR.`,
      sources,
    };
  }

  return {
    ar: 'أستطيع الإجابة عن: الطلبات، أفضل منتج، التذاكر، أعلى العملاء شراءً، التوقعات، العملاء المحتملون، والفواتير. جرّب أحد الأمثلة بالأسفل.',
    en: 'I can answer about: orders, top product, tickets, top customers, forecast, leads and invoices. Try an example below.',
    sources: [],
  };
}

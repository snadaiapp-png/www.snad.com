import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';

async function GET_impl() {
  try {
    const user = await requireTenantUser('reports.view');
    const tenantId = user.tenantId!;
    const since14 = new Date(Date.now() - 14 * 86400000);

    const [orders14, topItems, byChannel, byStatus, topCustomers, quoteStats] = await Promise.all([
      prisma.order.findMany({
        where: { tenantId, status: { not: 'CANCELLED' }, createdAt: { gte: since14 } },
        select: { total: true, createdAt: true },
      }),
      prisma.orderItem.findMany({
        where: { order: { tenantId, status: { not: 'CANCELLED' } } },
        select: { productId: true, qty: true, unitPrice: true },
      }),
      prisma.order.groupBy({
        by: ['channel'], where: { tenantId, status: { not: 'CANCELLED' } },
        _sum: { total: true }, _count: true,
      }),
      prisma.order.groupBy({ by: ['status'], where: { tenantId }, _count: true }),
      prisma.order.groupBy({
        by: ['customerId'], where: { tenantId, status: { not: 'CANCELLED' }, customerId: { not: null } },
        _sum: { total: true }, _count: true, orderBy: { _sum: { total: 'desc' } }, take: 5,
      }),
      prisma.quotation.groupBy({ by: ['status'], where: { tenantId }, _count: true }),
    ]);

    // Aggregate daily sales
    const daily = new Map<string, number>();
    for (const o of orders14) {
      const k = o.createdAt.toISOString().slice(0, 10);
      daily.set(k, (daily.get(k) ?? 0) + o.total);
    }
    const salesByDay = [...daily.entries()].sort().map(([day, total]) => ({ day, total }));

    // Aggregate product revenue
    const prodMap = new Map<string, { qty: number; revenue: number }>();
    for (const it of topItems) {
      const cur = prodMap.get(it.productId) ?? { qty: 0, revenue: 0 };
      cur.qty += it.qty;
      cur.revenue += it.qty * it.unitPrice;
      prodMap.set(it.productId, cur);
    }
    const prodIds = [...prodMap.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 8).map((e) => e[0]);
    const products = await prisma.product.findMany({ where: { id: { in: prodIds } }, select: { id: true, nameAr: true, nameEn: true } });
    const topProducts = prodIds.map((id) => {
      const p = products.find((x) => x.id === id);
      return { id, nameAr: p?.nameAr ?? '—', nameEn: p?.nameEn ?? '—', ...(prodMap.get(id)!) };
    });

    const custIds = topCustomers.map((c) => c.customerId!);
    const customers = await prisma.customer.findMany({ where: { id: { in: custIds } }, select: { id: true, name: true } });
    const topCustomersOut = topCustomers.map((c) => ({
      id: c.customerId,
      name: customers.find((x) => x.id === c.customerId)?.name ?? '—',
      total: c._sum.total ?? 0, orders: c._count,
    }));

    const sent = quoteStats.find((q) => q.status === 'SENT')?._count ?? 0;
    const accepted = quoteStats.find((q) => q.status === 'ACCEPTED')?._count ?? 0;
    const totalQuotes = quoteStats.reduce((s, q) => s + q._count, 0);

    return ok({
      salesByDay,
      topProducts,
      byChannel: byChannel.map((c) => ({ channel: c.channel, total: c._sum.total ?? 0, count: c._count })),
      byStatus: byStatus.map((s) => ({ status: s.status, count: s._count })),
      topCustomers: topCustomersOut,
      quotes: { total: totalQuotes, sent, accepted, rate: sent > 0 ? Math.round((accepted / sent) * 100) : 0 },
      generatedAt: new Date().toISOString(),
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

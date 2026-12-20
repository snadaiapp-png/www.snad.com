/**
 * SNAD — Store Analytics (§30). Every number comes from real tables/events.
 * No synthetic figures anywhere.
 */
import { prisma } from '@/lib/db';

export type AnalyticsSummary = Awaited<ReturnType<typeof storeAnalytics>>;

export async function storeAnalytics(tenantId: string, days = 30) {
  const since = new Date(Date.now() - days * 86400000);

  const events = await prisma.storeEvent.groupBy({
    by: ['type'], where: { tenantId, createdAt: { gte: since } }, _count: { type: true },
  });
  const evCount = (t: string) => events.find((e) => e.type === t)?._count.type ?? 0;

  // Funnel
  const productViewed = evCount('product_viewed');
  const addToCart = evCount('add_to_cart');
  const checkoutStarted = evCount('checkout_started');
  const ordersCreated = evCount('order_created');

  // Top products by views (events) and by revenue (real order items)
  const viewsByProduct = await prisma.storeEvent.groupBy({
    by: ['productId'], where: { tenantId, createdAt: { gte: since }, type: 'product_viewed', productId: { not: null } },
    _count: { productId: true }, orderBy: { _count: { productId: 'desc' } }, take: 5,
  });
  const revenueByProduct = await prisma.orderItem.groupBy({
    by: ['productId'], where: { order: { tenantId, createdAt: { gte: since }, status: { not: 'CANCELLED' } } },
    _sum: { qty: true }, orderBy: { _sum: { qty: 'desc' } }, take: 5,
  });
  const productIds = [...new Set([...viewsByProduct.map((v) => v.productId!), ...revenueByProduct.map((r) => r.productId)])];
  const products = productIds.length > 0
    ? await prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, nameAr: true, nameEn: true, sku: true, slug: true } })
    : [];
  const pname = (id: string | null) => {
    const p = products.find((x) => x.id === id);
    return p ? { nameAr: p.nameAr, nameEn: p.nameEn, sku: p.sku, slug: p.slug } : null;
  };

  // Revenue by day (real orders only)
  const orders = await prisma.order.findMany({
    where: { tenantId, createdAt: { gte: since }, status: { not: 'CANCELLED' } },
    select: { createdAt: true, total: true, status: true },
  });
  const revenueByDay: { date: string; total: number; orders: number }[] = [];
  for (let d = days - 1; d >= 0; d--) {
    const dayStart = new Date(Date.now() - d * 86400000); dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    const dayOrders = orders.filter((o) => o.createdAt >= dayStart && o.createdAt < dayEnd);
    revenueByDay.push({
      date: dayStart.toISOString().slice(0, 10),
      total: Math.round(dayOrders.reduce((s, o) => s + o.total, 0) * 100) / 100,
      orders: dayOrders.length,
    });
  }

  // Abandoned carts: explicit ABANDONED + stale ACTIVE (>24h)
  const abandonedExplicit = await prisma.cart.count({ where: { tenantId, status: 'ABANDONED' } });
  const staleCutoff = new Date(Date.now() - 24 * 3600000);
  const staleActive = await prisma.cart.count({ where: { tenantId, status: 'ACTIVE', lastActivityAt: { lt: staleCutoff }, items: { some: {} } } });
  const abandonedCarts = await prisma.cart.findMany({
    where: { tenantId, OR: [{ status: 'ABANDONED' }, { status: 'ACTIVE', lastActivityAt: { lt: staleCutoff } }], items: { some: {} } },
    include: { items: { include: { product: { select: { nameAr: true, nameEn: true, price: true } } } } },
    orderBy: { lastActivityAt: 'desc' },
    take: 50,
  });

  // Search terms + zero-result searches (from real events)
  const searchEvents = await prisma.storeEvent.findMany({ where: { tenantId, createdAt: { gte: since }, type: { in: ['search', 'search_zero'] } }, select: { type: true, meta: true } });
  const termCounts = new Map<string, number>();
  const zeroCounts = new Map<string, number>();
  for (const e of searchEvents) {
    try {
      const q = e.meta ? String((JSON.parse(e.meta) as { q?: string }).q ?? '').trim() : '';
      if (!q) continue;
      if (e.type === 'search') termCounts.set(q, (termCounts.get(q) ?? 0) + 1);
      else zeroCounts.set(q, (zeroCounts.get(q) ?? 0) + 1);
    } catch { /* skip malformed */ }
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([term, count]) => ({ term, count }));

  // Quote + offer performance
  const quoteRequests = await prisma.quoteRequest.count({ where: { tenantId, createdAt: { gte: since } } });
  const openQuotes = await prisma.quotation.count({ where: { tenantId, status: { in: ['REQUESTED', 'UNDER_REVIEW', 'DRAFT', 'APPROVED', 'SENT', 'VIEWED'] } } });
  const offers = await prisma.offer.findMany({ where: { tenantId, status: 'PUBLISHED' }, select: { id: true, nameAr: true, nameEn: true, type: true, value: true, endsAt: true, usedCount: true, productId: true } });
  const offerViews = await prisma.storeEvent.groupBy({
    by: ['productId'], where: { tenantId, createdAt: { gte: since }, type: 'offer_viewed', productId: { not: null } }, _count: { productId: true },
  });
  const discountedOrders = await prisma.order.count({ where: { tenantId, createdAt: { gte: since }, discount: { gt: 0 } } });

  const revenue = Math.round(orders.reduce((s, o) => s + o.total, 0) * 100) / 100;
  return {
    days,
    counts: Object.fromEntries(events.map((e) => [e.type, e._count.type])),
    funnel: { productViewed, addToCart, checkoutStarted, ordersCreated, cartRate: productViewed > 0 ? Math.round((addToCart / productViewed) * 1000) / 10 : 0, orderRate: addToCart > 0 ? Math.round((ordersCreated / addToCart) * 1000) / 10 : 0 },
    revenue, ordersCount: orders.length,
    topViewed: viewsByProduct.map((v) => ({ product: pname(v.productId), views: v._count.productId })),
    topSelling: revenueByProduct.map((r) => ({ product: pname(r.productId), qty: r._sum.qty ?? 0 })),
    revenueByDay,
    abandoned: { total: abandonedExplicit + staleActive, staleActive, explicit: abandonedExplicit, list: abandonedCarts.map((c) => ({
      id: c.id, cartKey: c.cartKey.slice(0, 8) + '…', status: c.status, lastActivityAt: c.lastActivityAt.toISOString(),
      items: c.items.map((i) => ({ nameAr: i.product.nameAr, nameEn: i.product.nameEn, qty: i.qty, price: i.product.price })),
      value: Math.round(c.items.reduce((s, i) => s + i.product.price * i.qty, 0) * 100) / 100,
    })) },
    searchTerms: top(termCounts), zeroResultSearches: top(zeroCounts),
    quotes: { requests: quoteRequests, openDocuments: openQuotes },
    offers: offers.map((o) => ({ nameAr: o.nameAr, nameEn: o.nameEn, type: o.type, value: o.value, endsAt: o.endsAt?.toISOString() ?? null, usedCount: o.usedCount, views: offerViews.find((v) => v.productId === o.productId)?._count.productId ?? 0 })),
    discountedOrders,
  };
}

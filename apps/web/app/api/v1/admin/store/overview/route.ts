import { NextRequest } from 'next/server';
import { ok, handleApiError } from '@/lib/api/http';
import { requirePermission, resolveStoreTenantId } from '@/lib/auth/session';
import { prisma, withRequestScope } from '@/lib/db';

// Store Overview KPIs (Admin → Store) — real aggregates only.
async function GET_impl() {
  try {
    const user = await requirePermission('store.read');
    const tenantId = await resolveStoreTenantId(user);
    const since = new Date(Date.now() - 30 * 86400000);
    const [products, activeProducts, lowStock, orders30, revenue30, openOrders, pendingQuotes, quoteRequests, activeCarts, abandonedCarts, pendingReviews, activeOffers] = await Promise.all([
      prisma.product.count({ where: { tenantId } }),
      prisma.product.count({ where: { tenantId, status: 'ACTIVE' } }),
      prisma.product.count({ where: { tenantId, status: 'ACTIVE', productType: 'HARDWARE', stock: { lte: 10 } } }),
      prisma.order.count({ where: { tenantId, createdAt: { gte: since }, status: { not: 'CANCELLED' } } }),
      prisma.order.aggregate({ where: { tenantId, createdAt: { gte: since }, status: { not: 'CANCELLED' } }, _sum: { total: true } }),
      prisma.order.count({ where: { tenantId, status: { in: ['NEW', 'CONFIRMED'] } } }),
      prisma.quotation.count({ where: { tenantId, status: { in: ['REQUESTED', 'UNDER_REVIEW', 'DRAFT', 'APPROVED', 'SENT', 'VIEWED'] } } }),
      prisma.quoteRequest.count({ where: { tenantId, status: 'REQUESTED' } }),
      prisma.cart.count({ where: { tenantId, status: 'ACTIVE', items: { some: {} } } }),
      prisma.cart.count({ where: { tenantId, status: 'ABANDONED' } }),
      prisma.review.count({ where: { tenantId, status: 'PENDING' } }),
      prisma.offer.count({ where: { tenantId, status: 'PUBLISHED', OR: [{ endsAt: null }, { endsAt: { gte: new Date() } }] } }),
    ]);
    return ok({
      products: { total: products, active: activeProducts, lowStock },
      orders: { last30: orders30, open: openOrders, revenue30: Math.round((revenue30._sum.total ?? 0) * 100) / 100 },
      quotes: { open: pendingQuotes, newRequests: quoteRequests },
      carts: { active: activeCarts, abandoned: abandonedCarts },
      moderation: { pendingReviews },
      offers: { active: activeOffers },
      paymentsMode: 'OFF',
    });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

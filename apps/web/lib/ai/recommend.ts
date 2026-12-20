// SANAD AI — Product recommendations from real purchase history.
// Strategy: co-purchase affinity (items bought together with the customer's items),
// falling back to tenant best-sellers when history is thin.

import { prisma } from '@/lib/db';

export type RecItem = { productId: string; nameAr: string; nameEn: string; price: number; reason: string; score: number };

export async function recommendForCustomer(tenantId: string, customerId: string, limit = 4): Promise<RecItem[]> {
  const bought = await prisma.orderItem.findMany({
    where: { order: { tenantId, customerId, status: { not: 'CANCELLED' } } },
    select: { productId: true, qty: true },
  });
  const boughtIds = [...new Set(bought.map((b) => b.productId))];

  if (boughtIds.length > 0) {
    // Co-purchase: orders that contain any of the same products, pick other items
    const co = await prisma.orderItem.findMany({
      where: { order: { tenantId, status: { not: 'CANCELLED' }, NOT: { customerId: customerId } }, productId: { in: boughtIds } },
      select: { productId: true, qty: true },
    });
    const coIds = [...new Set(co.map((c) => c.productId))].filter((id) => !boughtIds.includes(id));
    if (coIds.length > 0) {
      const items = await prisma.product.findMany({
        where: { tenantId, id: { in: coIds.slice(0, 12) }, status: 'ACTIVE', stock: { gt: 0 } },
        take: limit,
      });
      if (items.length > 0) {
        return items.map((p) => ({
          productId: p.id, nameAr: p.nameAr, nameEn: p.nameEn, price: p.price,
          reason: 'CO_PURCHASE', score: 80,
        }));
      }
    }
  }

  // Fallback: tenant best sellers
  const best = await prisma.orderItem.groupBy({
    by: ['productId'],
    where: { order: { tenantId, status: { not: 'CANCELLED' } } },
    _sum: { qty: true },
    orderBy: { _sum: { qty: 'desc' } },
    take: limit,
  });
  const ids = best.map((b) => b.productId);
  const items = await prisma.product.findMany({
    where: { tenantId, id: { in: ids }, status: 'ACTIVE', NOT: { id: { in: boughtIds } } },
  });
  const byId = new Map(items.map((p) => [p.id, p]));
  return best
    .filter((b) => byId.has(b.productId))
    .map((b) => {
      const p = byId.get(b.productId)!;
      return {
        productId: p.id, nameAr: p.nameAr, nameEn: p.nameEn, price: p.price,
        reason: boughtIds.length ? 'BEST_SELLER' : 'POPULAR', score: 50 + (b._sum.qty ?? 0),
      };
    });
}

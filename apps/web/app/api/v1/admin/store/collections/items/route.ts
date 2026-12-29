import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Collection item management (add / reorder / remove products in a collection).
const patchSchema = z.object({
  collectionId: z.string().min(1),
  productIds: z.array(z.string()).max(50),
});

async function PUT_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { collectionId, productIds } = parsed.data;
    const col = await prisma.collection.findFirst({ where: { id: collectionId, tenantId: user.tenantId! } });
    if (!col) return fail(404, 'NOT_FOUND');
    const oldItems = await prisma.collectionItem.findMany({ where: { collectionId }, select: { productId: true } });
    await prisma.collectionItem.deleteMany({ where: { collectionId } });
    await prisma.collectionItem.createMany({ data: productIds.map((productId, position) => ({ collectionId, productId, position })) });
    await audit({
      tenantId: user.tenantId, userId: user.id, action: 'UPDATE', entity: 'Collection', entityId: collectionId,
      meta: { oldValue: oldItems.map((i) => i.productId), newValue: productIds }, ip: clientIp(req),
    });
    return ok({ updated: true, count: productIds.length });
  } catch (e) { return handleApiError(e); }
}

export function PUT(...args: Parameters<typeof PUT_impl>) {
  return withRequestScope(() => PUT_impl(...args));
}

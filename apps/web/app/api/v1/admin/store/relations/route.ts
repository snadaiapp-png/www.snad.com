import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Related / complementary product curation (§3/§7).
const addSchema = z.object({
  productId: z.string().min(1),
  relatedId: z.string().min(1),
  kind: z.enum(['RELATED', 'COMPLEMENTARY']).default('RELATED'),
  position: z.number().int().optional(),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const parsed = await parseBody(req, addSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const tenantId = await resolveStoreTenantId(user);
    const [a, b] = await Promise.all([
      prisma.product.findFirst({ where: { id: d.productId, tenantId } }),
      prisma.product.findFirst({ where: { id: d.relatedId, tenantId } }),
    ]);
    if (!a || !b) return fail(404, 'PRODUCT_NOT_FOUND');
    if (a.id === b.id) return fail(422, 'SELF_RELATION');
    const dupe = await prisma.productRelation.findUnique({ where: { productId_relatedId_kind: { productId: d.productId, relatedId: d.relatedId, kind: d.kind } } });
    if (dupe) return fail(409, 'RELATION_EXISTS');
    const rel = await prisma.productRelation.create({ data: d });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'ProductRelation', entityId: rel.id, meta: d, ip: clientIp(req) });
    return ok(rel, 201);
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const rel = await prisma.productRelation.findUnique({ where: { id }, include: { product: true } });
    if (!rel || rel.product.tenantId !== (await resolveStoreTenantId(user))) return fail(404, 'NOT_FOUND');
    await prisma.productRelation.delete({ where: { id } });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'DELETE', entity: 'ProductRelation', entityId: id, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) { return handleApiError(e); }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

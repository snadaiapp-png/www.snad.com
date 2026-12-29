import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Product SEO (Admin → Store → SEO) — centralized per-product SEO fields.
async function GET_impl(req: NextRequest) {
  try {
    const user = await requirePermission('store.read');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const url = new URL(req.url);
    const { skip, take, page, pageSize } = paginationParams(url, 50);
    const [items, total] = await Promise.all([
      prisma.product.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' }, skip, take,
        select: { id: true, sku: true, slug: true, nameAr: true, nameEn: true, status: true, seoTitle: true, seoDescription: true, shortDescAr: true, featured: true },
      }),
      prisma.product.count({ where: { tenantId } }),
    ]);
    return ok({ items, total, page, pageSize });
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  id: z.string().min(1),
  seoTitle: z.string().max(150).optional().nullable(),
  seoDescription: z.string().max(300).optional().nullable(),
  featured: z.boolean().optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('seo.manage');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const tenantId = await resolveStoreTenantId(user);
    const { id, ...fields } = parsed.data;
    const existing = await prisma.product.findFirst({ where: { id, tenantId } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const updated = await prisma.product.update({ where: { id }, data: fields, select: { id: true, seoTitle: true, seoDescription: true, featured: true } });
    await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'ProductSEO', entityId: id, meta: { oldValue: { seoTitle: existing.seoTitle, seoDescription: existing.seoDescription }, newValue: fields }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

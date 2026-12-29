import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Product gallery images (§4): add / reorder / alt / set-main / remove.
const addSchema = z.object({
  productId: z.string().min(1),
  url: z.string().min(1).max(500),
  alt: z.string().max(200).optional().default(''),
  mediaAssetId: z.string().optional().nullable(),
  isMain: z.boolean().optional().default(false),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const tenantId = await resolveStoreTenantId(user);
    const parsed = await parseBody(req, addSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const product = await prisma.product.findFirst({ where: { id: d.productId, tenantId } });
    if (!product) return fail(404, 'PRODUCT_NOT_FOUND');
    const count = await prisma.productImage.count({ where: { productId: d.productId } });
    if (count >= 12) return fail(422, 'GALLERY_FULL');
    if (d.isMain) await prisma.productImage.updateMany({ where: { productId: d.productId }, data: { isMain: false } });
    const img = await prisma.productImage.create({
      data: { productId: d.productId, url: d.url, alt: d.alt, mediaAssetId: d.mediaAssetId ?? null, isMain: d.isMain && count === 0 ? true : d.isMain, position: count },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'ProductImage', entityId: img.id, meta: { productId: d.productId, url: d.url.slice(0, 100) }, ip: clientIp(req) });
    return ok(img, 201);
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  id: z.string().min(1),
  alt: z.string().max(200).optional(),
  position: z.number().int().min(0).max(50).optional(),
  isMain: z.boolean().optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, ...fields } = parsed.data;
    const existing = await prisma.productImage.findUnique({ where: { id }, include: { product: true } });
    if (!existing || existing.product.tenantId !== (await resolveStoreTenantId(user))) return fail(404, 'NOT_FOUND');
    if (fields.isMain) await prisma.productImage.updateMany({ where: { productId: existing.productId }, data: { isMain: false } });
    const updated = await prisma.productImage.update({ where: { id }, data: fields });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'UPDATE', entity: 'ProductImage', entityId: id, meta: fields, ip: clientIp(req) });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const existing = await prisma.productImage.findUnique({ where: { id }, include: { product: true } });
    if (!existing || existing.product.tenantId !== (await resolveStoreTenantId(user))) return fail(404, 'NOT_FOUND');
    await prisma.productImage.delete({ where: { id } });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'DELETE', entity: 'ProductImage', entityId: id, meta: { productId: existing.productId }, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) { return handleApiError(e); }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

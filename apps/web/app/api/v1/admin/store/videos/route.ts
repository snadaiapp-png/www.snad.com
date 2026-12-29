import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';

// Product videos (§5): add/replace/preview/remove/archive + poster + order.
const addSchema = z.object({
  productId: z.string().min(1),
  url: z.string().min(1).max(500),
  provider: z.enum(['URL', 'YOUTUBE', 'VIMEO', 'UPLOAD']).default('URL'),
  posterUrl: z.string().max(500).optional().nullable(),
  title: z.string().max(150).optional().nullable(),
  caption: z.string().max(300).optional().nullable(),
  position: z.number().int().min(0).max(50).optional(),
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
    const count = await prisma.productVideo.count({ where: { productId: d.productId } });
    if (count >= 6) return fail(422, 'VIDEO_LIMIT');
    const video = await prisma.productVideo.create({
      data: { productId: d.productId, url: d.url, provider: d.provider, posterUrl: d.posterUrl ?? null, title: d.title ?? null, caption: d.caption ?? null, position: d.position ?? count },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'ProductVideo', entityId: video.id, meta: { productId: d.productId, provider: d.provider }, ip: clientIp(req) });
    return ok(video, 201);
  } catch (e) { return handleApiError(e); }
}

const patchSchema = z.object({
  id: z.string().min(1),
  url: z.string().max(500).optional(),
  posterUrl: z.string().max(500).optional().nullable(),
  title: z.string().max(150).optional().nullable(),
  caption: z.string().max(300).optional().nullable(),
  position: z.number().int().min(0).max(50).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, ...fields } = parsed.data;
    const existing = await prisma.productVideo.findUnique({ where: { id }, include: { product: true } });
    if (!existing || existing.product.tenantId !== (await resolveStoreTenantId(user))) return fail(404, 'NOT_FOUND');
    const updated = await prisma.productVideo.update({ where: { id }, data: fields });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'UPDATE', entity: 'ProductVideo', entityId: id, meta: { action: 'update', old: { url: existing.url, position: existing.position }, new: fields }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const existing = await prisma.productVideo.findUnique({ where: { id }, include: { product: true } });
    if (!existing || existing.product.tenantId !== (await resolveStoreTenantId(user))) return fail(404, 'NOT_FOUND');
    await prisma.productVideo.delete({ where: { id } });
    await audit({ tenantId: await resolveStoreTenantId(user), userId: user.id, action: 'DELETE', entity: 'ProductVideo', entityId: id, meta: { productId: existing.productId }, ip: clientIp(req) });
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

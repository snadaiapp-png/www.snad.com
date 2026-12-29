import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { deleteAsset, findMediaUsages, safeFilename } from '@/lib/media';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  alt: z.string().max(300).optional(),
  caption: z.string().max(500).optional(),
  filename: z.string().max(150).optional(),
  archived: z.boolean().optional(),
});

async function GET_impl(_req: NextRequest, ctx: Ctx) {
  try {
    await requirePermission('media.view');
    const { id } = await ctx.params;
    const asset = await prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) return fail(404, 'NOT_FOUND');
    const usages = await findMediaUsages(id);
    return ok({ ...asset, usages });
  } catch (e) {
    return handleApiError(e);
  }
}

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('media.manage');
    const { id } = await ctx.params;
    const asset = await prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const data: Record<string, unknown> = {};
    if (d.alt !== undefined) data.alt = d.alt.slice(0, 300);
    if (d.caption !== undefined) data.caption = d.caption.slice(0, 500);
    if (d.filename !== undefined) data.filename = safeFilename(d.filename);
    if (d.archived !== undefined) data.archived = d.archived;
    const updated = await prisma.mediaAsset.update({ where: { id }, data });
    await audit({ userId: user.id, action: 'UPDATE', entity: 'MediaAsset', entityId: id, meta: { fields: Object.keys(data) }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('media.manage');
    const { id } = await ctx.params;
    const result = await deleteAsset(id);
    if (!result.ok) {
      if (result.code === 'IN_USE') return fail(409, 'MEDIA_IN_USE', result.usages);
      return fail(404, 'NOT_FOUND');
    }
    await audit({ userId: user.id, action: 'DELETE', entity: 'MediaAsset', entityId: id, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

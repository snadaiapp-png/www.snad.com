import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { stripTags } from '@/lib/rich-text';
import { createVersion } from '@/lib/versions';

type Ctx = { params: Promise<{ id: string }> };

async function GET_impl(_req: NextRequest, ctx: Ctx) {
  try {
    await requirePermission('content.view');
    const { id } = await ctx.params;
    const page = await prisma.cmsPage.findUnique({
      where: { id },
      include: { sections: { orderBy: { position: 'asc' } } },
    });
    if (!page) return fail(404, 'NOT_FOUND');
    return ok(page);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  titleAr: z.string().trim().min(2).max(200).optional(),
  titleEn: z.string().trim().min(2).max(200).optional(),
  slug: z.string().regex(/^[a-z0-9-]{2,60}$/).optional(),
  seoTitle: z.string().max(200).optional(),
  seoDescription: z.string().max(400).optional(),
  ogTitle: z.string().max(200).optional(),
  ogDescription: z.string().max(400).optional(),
  ogImageId: z.string().max(64).optional(),
});

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('content.manage');
    const { id } = await ctx.params;
    const page = await prisma.cmsPage.findUnique({ where: { id } });
    if (!page) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    if (d.slug && d.slug !== page.slug) {
      const clash = await prisma.cmsPage.findUnique({ where: { slug: d.slug } });
      if (clash) return fail(409, 'SLUG_TAKEN');
    }
    // Rich-text fields are sanitized at the boundary (XSS defense).
    const data: Record<string, unknown> = { updatedBy: user.id };
    for (const [k, v] of Object.entries(d)) {
      if (v === undefined) continue;
      if (k === 'seoTitle' || k === 'ogTitle') data[k] = stripTags(v).slice(0, 200);
      else if (k === 'seoDescription' || k === 'ogDescription') data[k] = stripTags(v).slice(0, 400);
      else data[k] = v;
    }
    const updated = await prisma.cmsPage.update({ where: { id }, data });

    // Append-only version snapshot after every content change.
    const last = await prisma.entityVersion.findFirst({
      where: { entity: 'CmsPage', entityId: id }, orderBy: { versionNo: 'desc' },
    });
    await prisma.entityVersion.create({
      data: {
        entity: 'CmsPage', entityId: id, versionNo: (last?.versionNo ?? 0) + 1,
        snapshot: JSON.stringify(updated), note: 'page-updated',
        actorId: user.id, actorName: user.name,
      },
    });
    await audit({ userId: user.id, action: 'UPDATE', entity: 'CmsPage', entityId: id, meta: { fields: Object.keys(d) }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('content.manage');
    const { id } = await ctx.params;
    const page = await prisma.cmsPage.findUnique({ where: { id } });
    if (!page) return fail(404, 'NOT_FOUND');
    await prisma.cmsPage.delete({ where: { id } });
    await audit({ userId: user.id, action: 'DELETE', entity: 'CmsPage', entityId: id, meta: { slug: page.slug }, ip: clientIp(req) });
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

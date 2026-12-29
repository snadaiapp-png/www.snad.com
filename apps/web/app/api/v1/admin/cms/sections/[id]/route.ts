import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { sanitizeRichText, stripTags } from '@/lib/rich-text';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  titleAr: z.string().max(200).nullable().optional(),
  titleEn: z.string().max(200).nullable().optional(),
  bodyAr: z.string().max(60000).nullable().optional(), // raw HTML — sanitized below
  bodyEn: z.string().max(60000).nullable().optional(),
  data: z.record(z.string(), z.unknown()).nullable().optional(),  // JSON payload — keys sanitized below
  hidden: z.boolean().optional(),
  move: z.enum(['up', 'down', 'top', 'bottom']).optional(),
  duplicate: z.boolean().optional(),
});

/** Walk arbitrary section JSON and sanitize every string value. */
function sanitizeData(value: unknown): unknown {
  if (typeof value === 'string') return value.length > 60 ? sanitizeRichText(value) : stripTags(value).slice(0, 500);
  if (Array.isArray(value)) return value.slice(0, 50).map(sanitizeData);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'href' || k === 'ctaHref' || k === 'url' || k === 'link' || k === 'mapUrl') {
        const u = String(v ?? '');
        out[k] = /^(https?:\/\/|\/(?!\/)|mailto:|tel:)/i.test(u) ? u.slice(0, 500) : '';
        continue;
      }
      out[k.slice(0, 40)] = sanitizeData(v);
    }
    return out;
  }
  return value;
}

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('content.manage');
    const { id } = await ctx.params;
    const section = await prisma.cmsSection.findUnique({ where: { id } });
    if (!section) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    let current = section;

    if (d.duplicate) {
      const siblings = await prisma.cmsSection.findMany({ where: { pageId: section.pageId }, orderBy: { position: 'asc' } });
      const below = siblings.filter((s) => s.position > section.position);
      // shift everything below by one
      for (const s of below) {
        await prisma.cmsSection.update({ where: { id: s.id }, data: { position: s.position + 1 } });
      }
      current = await prisma.cmsSection.create({
        data: {
          pageId: section.pageId, type: section.type,
          titleAr: section.titleAr, titleEn: section.titleEn,
          bodyAr: section.bodyAr, bodyEn: section.bodyEn, data: section.data,
          position: section.position + 1, hidden: section.hidden,
        },
      });
      await audit({ userId: user.id, action: 'CREATE', entity: 'CmsSection', entityId: current.id, meta: { duplicatedFrom: id }, ip: clientIp(req) });
      if (Object.keys(d).length === 1) return ok(current);
    }

    const data: Record<string, unknown> = {};
    if (d.titleAr !== undefined) data.titleAr = d.titleAr === null ? null : stripTags(d.titleAr).slice(0, 200);
    if (d.titleEn !== undefined) data.titleEn = d.titleEn === null ? null : stripTags(d.titleEn).slice(0, 200);
    if (d.bodyAr !== undefined) data.bodyAr = sanitizeRichText(d.bodyAr ?? '');
    if (d.bodyEn !== undefined) data.bodyEn = sanitizeRichText(d.bodyEn ?? '');
    if (d.data !== undefined) data.data = JSON.stringify(sanitizeData(d.data ?? {}));
    if (d.hidden !== undefined) data.hidden = d.hidden;
    if (Object.keys(data).length > 0) {
      current = await prisma.cmsSection.update({ where: { id }, data });
    }

    if (d.move) {
      const siblings = await prisma.cmsSection.findMany({ where: { pageId: section.pageId }, orderBy: { position: 'asc' } });
      const idx = siblings.findIndex((s) => s.id === id);
      if (idx >= 0) {
        let target = idx;
        if (d.move === 'up') target = Math.max(0, idx - 1);
        if (d.move === 'down') target = Math.min(siblings.length - 1, idx + 1);
        if (d.move === 'top') target = 0;
        if (d.move === 'bottom') target = siblings.length - 1;
        const reordered = [...siblings];
        const [moved] = reordered.splice(idx, 1);
        reordered.splice(target, 0, moved);
        for (let i = 0; i < reordered.length; i++) {
          await prisma.cmsSection.update({ where: { id: reordered[i].id }, data: { position: i } });
        }
      }
    }

    await audit({ userId: user.id, action: 'UPDATE', entity: 'CmsSection', entityId: id, meta: { fields: Object.keys(d) }, ip: clientIp(req) });
    return ok(current);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('content.manage');
    const { id } = await ctx.params;
    const section = await prisma.cmsSection.findUnique({ where: { id } });
    if (!section) return fail(404, 'NOT_FOUND');
    await prisma.cmsSection.delete({ where: { id } });
    await audit({ userId: user.id, action: 'DELETE', entity: 'CmsSection', entityId: id, meta: { pageId: section.pageId }, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

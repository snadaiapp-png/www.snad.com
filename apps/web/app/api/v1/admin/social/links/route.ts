import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';

const PLATFORMS = ['instagram', 'x', 'tiktok', 'linkedin', 'youtube', 'whatsapp', 'snapchat'] as const;

const createSchema = z.object({
  platform: z.enum(PLATFORMS),
  url: z.string().trim().url().max(500).refine((u) => /^https:\/\//i.test(u), 'HTTPS_ONLY'),
  label: z.string().max(80).optional(),
});

// Social LINKS shown on the public website (footer/contact/CTA).
async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('social.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const max = await prisma.socialLink.aggregate({ _max: { position: true } });
    const created = await prisma.socialLink.create({
      data: {
        platform: parsed.data.platform, url: parsed.data.url,
        label: parsed.data.label ?? null, position: (max._max.position ?? -1) + 1,
        updatedBy: user.id,
      },
    });
    await audit({ userId: user.id, action: 'CREATE', entity: 'SocialLink', entityId: created.id, meta: { platform: created.platform }, ip: clientIp(req) });
    return ok(created, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  id: z.string().min(6),
  url: z.string().trim().url().max(500).refine((u) => /^https:\/\//i.test(u)).optional(),
  label: z.string().max(80).nullable().optional(),
  enabled: z.boolean().optional(),
  move: z.enum(['up', 'down']).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('social.manage');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, url, label, enabled, move } = parsed.data;
    const link = await prisma.socialLink.findUnique({ where: { id } });
    if (!link) return fail(404, 'NOT_FOUND');

    if (move) {
      const all = await prisma.socialLink.findMany({ orderBy: { position: 'asc' } });
      const idx = all.findIndex((l) => l.id === id);
      const target = move === 'up' ? Math.max(0, idx - 1) : Math.min(all.length - 1, idx + 1);
      const reordered = [...all];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(target, 0, moved);
      for (let i = 0; i < reordered.length; i++) {
        await prisma.socialLink.update({ where: { id: reordered[i].id }, data: { position: i, updatedBy: user.id } });
      }
    }
    const updated = await prisma.socialLink.update({
      where: { id },
      data: { ...(url ? { url } : {}), ...(label !== undefined ? { label } : {}), ...(enabled !== undefined ? { enabled } : {}), updatedBy: user.id },
    });
    await audit({ userId: user.id, action: 'UPDATE', entity: 'SocialLink', entityId: id, meta: { fields: Object.keys(parsed.data) }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requirePermission('social.manage');
    const url = new URL(req.url);
    const id = url.searchParams.get('id') ?? '';
    const link = await prisma.socialLink.findUnique({ where: { id } });
    if (!link) return fail(404, 'NOT_FOUND');
    await prisma.socialLink.delete({ where: { id } });
    await audit({ userId: user.id, action: 'DELETE', entity: 'SocialLink', entityId: id, meta: { platform: link.platform }, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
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

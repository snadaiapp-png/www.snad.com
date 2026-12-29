import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { createVersion } from '@/lib/versions';

async function GET_impl(req: NextRequest) {
  try {
    await requirePermission('content.view');
    const { page, pageSize, skip, take } = paginationParams(new URL(req.url), 20);
    const [rows, total] = await Promise.all([
      prisma.cmsPage.findMany({
        orderBy: { updatedAt: 'desc' }, skip, take,
        include: { sections: { orderBy: { position: 'asc' } } },
      }),
      prisma.cmsPage.count(),
    ]);
    return ok({ items: rows, page, pageSize, total });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,60}$/, 'SLUG_FORMAT'),
  titleAr: z.string().trim().min(2).max(200),
  titleEn: z.string().trim().min(2).max(200),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('content.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const exists = await prisma.cmsPage.findUnique({ where: { slug: parsed.data.slug } });
    if (exists) return fail(409, 'SLUG_TAKEN');
    const created = await prisma.cmsPage.create({
      data: {
        slug: parsed.data.slug,
        titleAr: parsed.data.titleAr, titleEn: parsed.data.titleEn,
        createdBy: user.id, updatedBy: user.id,
      },
    });
    await createVersion('CmsPage', created.id, created, 'page-created', { id: user.id, name: user.name });
    await audit({ userId: user.id, action: 'CREATE', entity: 'CmsPage', entityId: created.id, meta: { slug: created.slug }, ip: clientIp(req) });
    return ok(created, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

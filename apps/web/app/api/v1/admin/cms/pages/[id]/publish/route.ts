import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { createVersion } from '@/lib/versions';

type Ctx = { params: Promise<{ id: string }> };

const actionSchema = z.object({ action: z.enum(['publish', 'unpublish']) });

// DRAFT → PUBLISHED and back. Save ≠ publish: publishing is explicit.
async function POST_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('content.manage');
    const { id } = await ctx.params;
    const page = await prisma.cmsPage.findUnique({
      where: { id }, include: { sections: { select: { id: true } } },
    });
    if (!page) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, actionSchema);
    if ('response' in parsed) return parsed.response;
    const { action } = parsed.data;

    if (action === 'publish' && page.sections.length === 0) {
      return fail(422, 'EMPTY_PAGE');
    }
    const updated = await prisma.cmsPage.update({
      where: { id },
      data: action === 'publish'
        ? { status: 'PUBLISHED', publishedAt: new Date() }
        : { status: 'DRAFT', publishedAt: null },
    });
    await createVersion('CmsPage', id, updated, action, { id: user.id, name: user.name });
    await audit({ userId: user.id, action: 'STATUS_CHANGE', entity: 'CmsPage', entityId: id, meta: { to: updated.status }, ip: clientIp(req) });
    return ok({ status: updated.status, publishedAt: updated.publishedAt });
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

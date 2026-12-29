import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { stripTags } from '@/lib/rich-text';

const createSchema = z.object({
  pageId: z.string().min(6),
  type: z.enum(['hero', 'text', 'features', 'faq', 'cta', 'cards']),
  titleAr: z.string().max(200).optional(),
  titleEn: z.string().max(200).optional(),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('content.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const { pageId, type, titleAr, titleEn } = parsed.data;
    const page = await prisma.cmsPage.findUnique({ where: { id: pageId } });
    if (!page) return fail(404, 'PAGE_NOT_FOUND');
    const max = await prisma.cmsSection.aggregate({ where: { pageId }, _max: { position: true } });
    const created = await prisma.cmsSection.create({
      data: {
        pageId, type, titleAr: titleAr != null ? stripTags(titleAr).slice(0, 200) : null, titleEn: titleEn != null ? stripTags(titleEn).slice(0, 200) : null,
        position: (max._max.position ?? -1) + 1,
        bodyAr: '', bodyEn: '', data: JSON.stringify(sectionSkeleton(type)),
      },
    });
    await audit({ userId: user.id, action: 'CREATE', entity: 'CmsSection', entityId: created.id, meta: { pageId, type }, ip: clientIp(req) });
    return ok(created, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

function sectionSkeleton(type: string): Record<string, unknown> {
  switch (type) {
    case 'hero': return { ctaLabel: '', ctaHref: '', imageId: '' };
    case 'features': return { items: [{ icon: '', titleAr: '', titleEn: '', descAr: '', descEn: '' }] };
    case 'faq': return { items: [{ qAr: '', qEn: '', aAr: '', aEn: '' }] };
    case 'cards': return { items: [{ titleAr: '', titleEn: '', descAr: '', descEn: '', imageId: '' }] };
    case 'cta': return { ctaLabel: '', ctaHref: '' };
    default: return {};
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

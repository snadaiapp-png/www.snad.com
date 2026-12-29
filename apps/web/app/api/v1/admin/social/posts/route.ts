import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { attemptPublish } from '@/lib/social';

const PLATFORMS = ['instagram', 'x', 'tiktok', 'linkedin', 'youtube'] as const;

// Compose: platform-specific limits validated server-side (per-provider payloads differ).
const LIMITS: Record<(typeof PLATFORMS)[number], number> = {
  instagram: 2200, x: 280, tiktok: 2200, linkedin: 3000, youtube: 5000,
};

const createSchema = z.object({
  platform: z.enum(PLATFORMS),
  content: z.string().trim().min(1).max(5000),
  link: z.string().trim().url().max(500).optional(),
  mediaAssetId: z.string().max(64).optional(),
  action: z.enum(['draft', 'schedule', 'publish_now']),
  scheduledAt: z.string().datetime().optional(),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('social.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    if (d.content.length > LIMITS[d.platform]) {
      return fail(422, 'TOO_LONG_FOR_PLATFORM', { limit: LIMITS[d.platform] });
    }
    if (d.action === 'schedule' && !d.scheduledAt) return fail(422, 'SCHEDULE_REQUIRED');

    const post = await prisma.socialPost.create({
      data: {
        platform: d.platform, content: d.content, link: d.link ?? null,
        mediaAssetId: d.mediaAssetId ?? null,
        status: d.action === 'schedule' ? 'SCHEDULED' : 'DRAFT',
        scheduledAt: d.scheduledAt ? new Date(d.scheduledAt) : null,
        createdBy: user.id,
      },
    });
    await audit({
      userId: user.id, action: 'CREATE', entity: 'SocialPost', entityId: post.id,
      meta: { platform: d.platform, action: d.action }, ip: clientIp(req),
    });

    if (d.action === 'publish_now') {
      const result = await attemptPublish({ id: post.id, platform: d.platform, content: d.content, link: d.link ?? null }, { id: user.id, name: user.name });
      const after = await prisma.socialPost.findUnique({ where: { id: post.id } });
      return ok({ post: after, publish: result }, 201);
    }
    return ok({ post }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

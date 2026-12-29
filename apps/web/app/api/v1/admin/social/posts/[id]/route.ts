import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { attemptPublish } from '@/lib/social';

type Ctx = { params: Promise<{ id: string }> };

// Publish attempt (honest result) or delete a draft/failed post.
async function POST_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('social.manage');
    const { id } = await ctx.params;
    const post = await prisma.socialPost.findUnique({ where: { id } });
    if (!post) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, z.object({ action: z.enum(['publish', 'retry']) }));
    if ('response' in parsed) return parsed.response;
    const result = await attemptPublish({ id: post.id, platform: post.platform, content: post.content, link: post.link, mediaAssetId: post.mediaAssetId }, { id: user.id, name: user.name });
    const after = await prisma.socialPost.findUnique({ where: { id } });
    return ok({ post: after, publish: result });
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('social.manage');
    const { id } = await ctx.params;
    const post = await prisma.socialPost.findUnique({ where: { id } });
    if (!post) return fail(404, 'NOT_FOUND');
    if (post.status === 'PUBLISHED') return fail(409, 'PUBLISHED_IMMUTABLE');
    await prisma.socialPost.delete({ where: { id } });
    await audit({ userId: user.id, action: 'DELETE', entity: 'SocialPost', entityId: id, meta: { platform: post.platform }, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}

import { prisma } from '@/lib/db';
import { requirePermission } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';
import { getConnectorStatuses } from '@/lib/social';

// Admin → Social Media: public links + honest connector statuses + composer history.
export async function GET() {
  try {
    await requirePermission('social.view');
    const [links, connectors, posts] = await Promise.all([
      prisma.socialLink.findMany({ orderBy: { position: 'asc' } }),
      getConnectorStatuses(),
      prisma.socialPost.findMany({ orderBy: { updatedAt: 'desc' }, take: 50 }),
    ]);
    return ok({ links, connectors, posts });
  } catch (e) {
    return handleApiError(e);
  }
}

import { prisma } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';

export async function POST() {
  try {
    const user = await requireTenantUser('notifications.view');
    const res = await prisma.notification.updateMany({ where: { tenantId: user.tenantId!, read: false }, data: { read: true } });
    return ok({ updated: res.count });
  } catch (e) {
    return handleApiError(e);
  }
}

import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';

async function POST_impl() {
  try {
    const user = await requireTenantUser('notifications.view');
    const res = await prisma.notification.updateMany({ where: { tenantId: user.tenantId!, read: false }, data: { read: true } });
    return ok({ updated: res.count });
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, handleApiError, paginationParams } from '@/lib/api/http';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('notifications.view');
    const tenantId = user.tenantId!;
    const { skip, take, page, pageSize } = paginationParams(new URL(req.url), 15);
    const [rows, count, unread] = await Promise.all([
      prisma.notification.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.notification.count({ where: { tenantId } }),
      prisma.notification.count({ where: { tenantId, read: false } }),
    ]);
    return ok({ items: rows, page, pageSize, total: count, unread });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

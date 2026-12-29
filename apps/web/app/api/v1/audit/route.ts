import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, handleApiError, paginationParams } from '@/lib/api/http';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('audit.view');
    const tenantId = user.tenantId!;
    const { skip, take, page, pageSize } = paginationParams(new URL(req.url), 20);
    const where = { tenantId };
    const [rows, count] = await Promise.all([
      prisma.auditLog.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: {
          id: true, action: true, entity: true, entityId: true, meta: true, ip: true, createdAt: true,
          user: { select: { name: true, email: true, role: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);
    return ok({ items: rows, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

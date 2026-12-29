import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission } from '@/lib/auth/session';
import { ok, handleApiError, paginationParams } from '@/lib/api/http';

// Full audit trail (Super Admin view) — append-only; no records can be edited via UI.
async function GET_impl(req: NextRequest) {
  try {
    await requirePermission('audit.view');
    const url = new URL(req.url);
    const { page, pageSize, skip, take } = paginationParams(url, 20);
    const action = url.searchParams.get('action') ?? '';
    const entity = url.searchParams.get('entity') ?? '';
    const where = {
      ...(action && action !== 'ALL' ? { action } : {}),
      ...(entity && entity !== 'ALL' ? { entity } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        include: { user: { select: { name: true, email: true } } },
      }),
      prisma.auditLog.count({ where }),
    ]);
    return ok({
      items: rows.map((r) => ({
        id: r.id, action: r.action, entity: r.entity, entityId: r.entityId,
        actor: r.user?.name ?? 'نظام', meta: r.meta, ip: r.ip, createdAt: r.createdAt,
      })),
      page, pageSize, total,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';

// Platform admin console — cross-tenant metadata ONLY (never tenant business data).
async function GET_impl() {
  try {
    await requirePermission('admin.platform');
    const [tenants, usersCount, ordersCount, ticketsCount, invoicesCount] = await Promise.all([
      prisma.tenant.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, name: true, slug: true, plan: true, status: true, createdAt: true,
          _count: { select: { users: true, orders: true } },
        },
      }),
      prisma.user.count({ where: { tenantId: { not: null } } }),
      prisma.order.count(),
      prisma.ticket.count(),
      prisma.invoice.count(),
    ]);
    return ok({
      stats: { tenants: tenants.length, users: usersCount, orders: ordersCount, tickets: ticketsCount, invoices: invoicesCount },
      tenants: tenants.map((t) => ({ ...t, usersCount: t._count.users, ordersCount: t._count.orders })),
      governance: { deploymentGate: 'G1=HOLD', production: 'NO-GO', payments: 'OFF' },
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

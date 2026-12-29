import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';
import { computeInsights, forecastNextWeek } from '@/lib/ai/insights';

async function GET_impl() {
  try {
    const user = await requireTenantUser('dashboard.view');
    const tenantId = user.tenantId!;
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86400000);

    const [sales7, openOrders, pipeline, wonValue, openTickets, unpaidSum, unpaidCount, newLeads, recentOrders, stageGroups, insights, forecast] =
      await Promise.all([
        prisma.order.aggregate({ where: { tenantId, status: { not: 'CANCELLED' }, createdAt: { gte: weekAgo } }, _sum: { total: true }, _count: true }),
        prisma.order.count({ where: { tenantId, status: { in: ['NEW', 'CONFIRMED'] } } }),
        prisma.opportunity.aggregate({ where: { tenantId, stage: { in: ['NEW', 'DISCOVERY', 'PROPOSAL', 'NEGOTIATION'] } }, _sum: { value: true }, _count: true }),
        prisma.opportunity.aggregate({ where: { tenantId, stage: 'WON' }, _sum: { value: true } }),
        prisma.ticket.count({ where: { tenantId, status: { in: ['OPEN', 'PENDING'] } } }),
        prisma.invoice.aggregate({ where: { tenantId, status: { in: ['UNPAID', 'OVERDUE'] } }, _sum: { total: true }, _count: true }),
        prisma.invoice.count({ where: { tenantId, status: 'OVERDUE' } }),
        prisma.lead.count({ where: { tenantId, createdAt: { gte: weekAgo } } }),
        prisma.order.findMany({
          where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 6,
          select: { id: true, orderNo: true, status: true, total: true, createdAt: true, customer: { select: { name: true } } },
        }),
        prisma.opportunity.groupBy({ by: ['stage'], where: { tenantId, stage: { in: ['NEW', 'DISCOVERY', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] } }, _sum: { value: true }, _count: true }),
        computeInsights(tenantId),
        forecastNextWeek(tenantId),
      ]);

    return ok({
      kpis: {
        sales7: sales7._sum.total ?? 0, orders7: sales7._count,
        openOrders,
        pipeline: pipeline._sum.value ?? 0, pipelineCount: pipeline._count,
        wonValue: wonValue._sum.value ?? 0,
        openTickets,
        unpaid: unpaidSum._sum.total ?? 0, unpaidCount, overdueCount: unpaidCount,
        newLeads,
      },
      recentOrders,
      pipelineByStage: stageGroups.map((g) => ({ stage: g.stage, value: g._sum.value ?? 0, count: g._count })),
      insights,
      forecast,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

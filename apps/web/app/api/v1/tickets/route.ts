import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { nextDocNumber } from '@/lib/numbering';
import { slaDueDates, slaState, type TicketPriority } from '@/lib/commerce/sla';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('tickets.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const status = url.searchParams.get('status') ?? '';
    const priority = url.searchParams.get('priority') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url);
    const where = {
      tenantId,
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(q ? { OR: [{ subject: { contains: q, mode: 'insensitive' as const } }, { ticketNo: { contains: q, mode: 'insensitive' as const } }, { customer: { name: { contains: q, mode: 'insensitive' as const } } }] } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.ticket.findMany({
        where, orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }], skip, take,
        select: {
          id: true, ticketNo: true, subject: true, priority: true, status: true, createdAt: true,
          firstResponseDueAt: true, resolveDueAt: true, escalatedAt: true,
          customer: { select: { id: true, name: true } },
          assignee: { select: { id: true, name: true } },
          _count: { select: { replies: true } },
        },
      }),
      prisma.ticket.count({ where }),
    ]);
    // V4.1 §3 — escalation sweep: persist escalatedAt once for overdue unresolved tickets
    const now = new Date();
    const overdueIds = rows
      .filter((t) => slaState({
        status: t.status,
        priority: t.priority as TicketPriority,
        createdAt: t.createdAt,
        firstResponseDueAt: t.firstResponseDueAt,
        resolveDueAt: t.resolveDueAt,
        escalatedAt: t.escalatedAt,
      }, now).escalated)
      .map((t) => t.id);
    if (overdueIds.length) {
      await prisma.ticket.updateMany({ where: { id: { in: overdueIds } }, data: { escalatedAt: now } });
      for (const t of rows) if (overdueIds.includes(t.id)) t.escalatedAt = now;
    }
    const items = rows.map((t) => ({
      ...t,
      sla: slaState({
        status: t.status,
        priority: t.priority as TicketPriority,
        createdAt: t.createdAt,
        firstResponseDueAt: t.firstResponseDueAt,
        resolveDueAt: t.resolveDueAt,
        escalatedAt: t.escalatedAt,
      }, now),
    }));
    return ok({ items, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  customerId: z.string().min(1),
  subject: z.string().min(3).max(160),
  body: z.string().min(3).max(4000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('tickets.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const customer = await prisma.customer.findFirst({ where: { id: d.customerId, tenantId } });
    if (!customer) return fail(404, 'CUSTOMER_NOT_FOUND');
    const ticketNo = await nextDocNumber(tenantId, 'ticket');
    const sla = slaDueDates(d.priority);

    const ticket = await prisma.ticket.create({
      data: { tenantId, ticketNo, customerId: d.customerId, subject: d.subject, body: d.body, priority: d.priority, status: 'OPEN',
        firstResponseDueAt: sla.firstResponseDueAt, resolveDueAt: sla.resolveDueAt },
    });
    await prisma.notification.create({
      data: {
        tenantId, type: 'TICKET',
        titleAr: `تذكرة جديدة ${ticketNo}`, titleEn: `New ticket ${ticketNo}`,
        bodyAr: `${d.subject} — الأولوية: ${d.priority}`, bodyEn: `${d.subject} — priority: ${d.priority}`,
        link: '/tickets',
      },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Ticket', entityId: ticket.id, meta: { ticketNo, priority: d.priority }, ip: clientIp(req) });
    return ok(ticket, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

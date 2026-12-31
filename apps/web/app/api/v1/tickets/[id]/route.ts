import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { slaDueDates, slaState, type TicketPriority } from '@/lib/commerce/sla';

type Ctx = { params: Promise<{ id: string }> };

async function GET_impl(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('tickets.view');
    const { id } = await ctx.params;
    const ticket = await prisma.ticket.findFirst({
      where: { id, tenantId: user.tenantId! },
      select: {
        id: true, ticketNo: true, subject: true, body: true, priority: true, status: true, createdAt: true,
        firstResponseDueAt: true, resolveDueAt: true, escalatedAt: true,
        customer: { select: { id: true, name: true, email: true, phone: true } },
        assignee: { select: { id: true, name: true } },
        replies: { orderBy: { createdAt: 'asc' }, select: { id: true, body: true, createdAt: true, author: { select: { name: true, role: true } } } },
      },
    });
    if (!ticket) return fail(404, 'NOT_FOUND');
    const sla = slaState({
      status: ticket.status,
      priority: ticket.priority as TicketPriority,
      createdAt: ticket.createdAt,
      firstResponseDueAt: ticket.firstResponseDueAt,
      resolveDueAt: ticket.resolveDueAt,
      escalatedAt: ticket.escalatedAt,
    });
    return ok({ ...ticket, sla });
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  action: z.enum(['assign', 'resolve', 'close', 'reopen', 'wait-customer']).optional(),
  assigneeId: z.string().optional().or(z.literal('')),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
});

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('tickets.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const existing = await prisma.ticket.findFirst({ where: { id, tenantId } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { action, assigneeId, priority } = parsed.data;

    const data: Record<string, unknown> = {};
    if (priority) {
      data.priority = priority;
      // V4.1 §3 — SLA windows follow the ticket's effective priority
      const due = slaDueDates(priority);
      data.firstResponseDueAt = due.firstResponseDueAt;
      data.resolveDueAt = due.resolveDueAt;
    }
    if (action === 'assign') {
      if (!assigneeId) return fail(422, 'ASSIGNEE_REQUIRED');
      const target = await prisma.user.findFirst({ where: { id: assigneeId, tenantId, status: 'ACTIVE' }, select: { id: true, name: true } });
      if (!target) return fail(404, 'ASSIGNEE_NOT_FOUND');
      data.assigneeId = assigneeId;
    }
    if (action === 'resolve') data.status = 'RESOLVED';
    if (action === 'close') data.status = 'CLOSED';
    if (action === 'reopen') {
      data.status = 'OPEN';
      data.assigneeId = null;
      data.escalatedAt = null;
      // V4.1 §3 — a reopened ticket gets fresh SLA windows
      const due = slaDueDates((priority ?? existing.priority) as TicketPriority);
      data.firstResponseDueAt = due.firstResponseDueAt;
      data.resolveDueAt = due.resolveDueAt;
    }
    if (action === 'wait-customer') data.status = 'PENDING';

    const updated = await prisma.ticket.update({ where: { id }, data });
    await audit({ tenantId, userId: user.id, action: action ? 'STATUS_CHANGE' : 'UPDATE', entity: 'Ticket', entityId: id, meta: { ticketNo: existing.ticketNo, action: action ?? 'priority', ...(data.assigneeId ? { assignee: data.assigneeId } : {}) }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

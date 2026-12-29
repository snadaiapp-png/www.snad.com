import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

const replySchema = z.object({ body: z.string().min(1).max(4000) });

async function POST_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('tickets.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const ticket = await prisma.ticket.findFirst({ where: { id, tenantId } });
    if (!ticket) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, replySchema);
    if ('response' in parsed) return parsed.response;

    const reply = await prisma.ticketReply.create({
      data: { ticketId: id, authorId: user.id, body: parsed.data.body },
    });
    // Keep ticket open when staff replies (customer conversation active)
    if (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') {
      await prisma.ticket.update({ where: { id }, data: { status: 'OPEN' } });
    }
    await audit({ tenantId, userId: user.id, action: 'UPDATE', entity: 'TicketReply', entityId: reply.id, meta: { ticketNo: ticket.ticketNo }, ip: clientIp(req) });
    return ok(reply, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
